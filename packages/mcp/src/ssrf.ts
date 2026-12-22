import { lookup as dnsLookup } from 'node:dns/promises';
import { isIP } from 'node:net';
import { ToolSourceError } from '@mera/tools';

export type DnsResolver = (
  hostname: string,
  options: { all: true; verbatim: true },
) => Promise<ReadonlyArray<{ address: string; family: number }>>;

export interface McpUrlSafetyOptions {
  /** Allow localhost and private network targets for self-hosted development. */
  allowPrivateNetwork?: boolean;
  /** DNS resolver override, mainly for deterministic tests. */
  lookup?: DnsResolver;
}

export interface SafeFetchOptions {
  fetch?: typeof fetch;
  allowPrivateNetwork?: boolean;
  lookup?: DnsResolver;
  timeoutMs?: number;
  maxRedirects?: number;
}

export type SafeFetch = (input: string | URL, init?: RequestInit) => Promise<Response>;

const DEFAULT_FETCH_TIMEOUT_MS = 30_000;
const DEFAULT_MAX_REDIRECTS = 5;

const defaultLookup: DnsResolver = (hostname, options) => dnsLookup(hostname, options);

function normalizeHostname(hostname: string): string {
  return hostname.replace(/^\[|\]$/g, '').toLowerCase().replace(/\.+$/, '');
}

function parseIpv4(address: string): [number, number, number, number] | null {
  const parts = address.split('.');
  if (parts.length !== 4) return null;
  const octets: number[] = [];
  for (const part of parts) {
    if (!/^\d{1,3}$/.test(part)) return null;
    const value = Number(part);
    if (value < 0 || value > 255) return null;
    octets.push(value);
  }
  return octets as [number, number, number, number];
}

function parseIpv6(address: string): number[] | null {
  let value = address.toLowerCase();
  const zoneIndex = value.indexOf('%');
  if (zoneIndex >= 0) value = value.slice(0, zoneIndex);
  if (value.startsWith('[') && value.endsWith(']')) value = value.slice(1, -1);
  if (value === '') return null;

  // Convert an embedded IPv4 tail into two hex groups before parsing.
  const lastColon = value.lastIndexOf(':');
  if (lastColon >= 0 && value.includes('.')) {
    const octets = parseIpv4(value.slice(lastColon + 1));
    if (!octets) return null;
    const high = ((octets[0] << 8) | octets[1]).toString(16);
    const low = ((octets[2] << 8) | octets[3]).toString(16);
    value = `${value.slice(0, lastColon + 1)}${high}:${low}`;
  }

  const parseGroups = (part: string): number[] | null => {
    if (part === '') return [];
    const groups = part.split(':');
    const parsed: number[] = [];
    for (const group of groups) {
      if (!/^[0-9a-f]{1,4}$/.test(group)) return null;
      parsed.push(parseInt(group, 16));
    }
    return parsed;
  };

  const sections = value.split('::');
  if (sections.length > 2) return null;
  const head = parseGroups(sections[0] ?? '');
  if (!head) return null;
  if (sections.length === 1) {
    return head.length === 8 ? head : null;
  }
  const tail = parseGroups(sections[1] ?? '');
  if (!tail) return null;
  if (head.length + tail.length > 7) return null;
  const zeros = new Array<number>(8 - head.length - tail.length).fill(0);
  return [...head, ...zeros, ...tail];
}

function ipv4FromGroups(high: number, low: number): string {
  return `${(high >> 8) & 0xff}.${high & 0xff}.${(low >> 8) & 0xff}.${low & 0xff}`;
}

function isMetadataIpv4(address: string): boolean {
  const octets = parseIpv4(address);
  if (!octets) return false;
  return octets[0] === 169 && octets[1] === 254 && octets[2] === 169 && octets[3] === 254;
}

function isMetadataIpv6Groups(groups: number[]): boolean {
  const zeroPrefix = groups.slice(0, 5).every((group) => group === 0);
  if (zeroPrefix && (groups[5] === 0xffff || groups[5] === 0)) {
    if (isMetadataIpv4(ipv4FromGroups(groups[6] ?? 0, groups[7] ?? 0))) return true;
  }
  // AWS IMDS IPv6 endpoint fd00:ec2::254.
  return (
    groups[0] === 0xfd00 &&
    groups[1] === 0x0ec2 &&
    groups.slice(2, 7).every((group) => group === 0) &&
    groups[7] === 0x0254
  );
}

/** True for loopback, link-local, RFC1918, CGNAT, metadata and other non-public IPv4 ranges. */
export function isPrivateIpv4(address: string): boolean {
  const octets = parseIpv4(address);
  if (!octets) return false;
  const [a, b, c] = octets;
  if (a === 0) return true; // 0.0.0.0/8
  if (a === 10) return true; // 10.0.0.0/8
  if (a === 100 && b >= 64 && b <= 127) return true; // 100.64.0.0/10 CGNAT
  if (a === 127) return true; // loopback
  if (a === 169 && b === 254) return true; // link-local, includes 169.254.169.254
  if (a === 172 && b >= 16 && b <= 31) return true; // 172.16.0.0/12
  if (a === 192 && b === 0 && (c === 0 || c === 2)) return true; // reserved / documentation
  if (a === 192 && b === 168) return true; // 192.168.0.0/16
  if (a === 198 && (b === 18 || b === 19)) return true; // benchmarking
  if (a === 198 && b === 51 && c === 100) return true; // documentation
  if (a === 203 && b === 0 && c === 113) return true; // documentation
  if (a >= 224) return true; // multicast, reserved, broadcast
  return false;
}

function isPrivateIpv6Groups(groups: number[]): boolean {
  const zeroPrefix = groups.slice(0, 5).every((group) => group === 0);
  const g0 = groups[0] ?? 0;
  if (zeroPrefix && groups[5] === 0xffff) {
    // IPv4-mapped ::ffff:0:0/96.
    return isPrivateIpv4(ipv4FromGroups(groups[6] ?? 0, groups[7] ?? 0));
  }
  if (zeroPrefix && groups[5] === 0) {
    if (groups[6] === 0 && (groups[7] === 0 || groups[7] === 1)) return true; // :: and ::1
    // Deprecated IPv4-compatible ::/96.
    return isPrivateIpv4(ipv4FromGroups(groups[6] ?? 0, groups[7] ?? 0));
  }
  if ((g0 & 0xfe00) === 0xfc00) return true; // fc00::/7 unique local
  if ((g0 & 0xffc0) === 0xfe80) return true; // fe80::/10 link-local
  if ((g0 & 0xff00) === 0xff00) return true; // ff00::/8 multicast
  return false;
}

/** True for loopback, unique-local, link-local, IPv4-mapped private and multicast IPv6 ranges. */
export function isPrivateIpv6(address: string): boolean {
  const groups = parseIpv6(address);
  if (!groups) return false;
  return isPrivateIpv6Groups(groups);
}

/** True when the address is a private, loopback, link-local or otherwise non-public IP literal. */
export function isPrivateAddress(address: string): boolean {
  const version = isIP(address);
  if (version === 4) return isPrivateIpv4(address);
  if (version === 6) return isPrivateIpv6(address);
  return false;
}

function isMetadataAddress(address: string): boolean {
  const version = isIP(address);
  if (version === 4) return isMetadataIpv4(address);
  if (version === 6) {
    const groups = parseIpv6(address);
    return groups ? isMetadataIpv6Groups(groups) : false;
  }
  return false;
}

function isLocalhostName(hostname: string): boolean {
  return hostname === 'localhost' || hostname.endsWith('.localhost');
}

/**
 * Synchronously validates URL syntax, scheme and IP literals. DNS names are
 * resolved and checked by {@link assertSafeMcpUrl}.
 */
export function assertSafeMcpUrlSyntax(
  input: string,
  options: Pick<McpUrlSafetyOptions, 'allowPrivateNetwork'> = {},
): URL {
  let url: URL;
  try {
    url = new URL(input);
  } catch (error) {
    console.warn('[mera/mcp] Rejected an invalid MCP server URL');
    throw new ToolSourceError('validation', 'Invalid MCP server URL');
  }

  if (url.protocol !== 'http:' && url.protocol !== 'https:') {
    throw new ToolSourceError('ssrf', 'MCP server URL must use http or https');
  }

  const allowPrivate = options.allowPrivateNetwork === true;
  if (!allowPrivate && url.protocol !== 'https:') {
    throw new ToolSourceError('ssrf', 'MCP server URL must use HTTPS');
  }

  const host = normalizeHostname(url.hostname);
  if (host === '') {
    throw new ToolSourceError('validation', 'MCP server URL is missing a hostname');
  }

  if (isLocalhostName(host)) {
    if (!allowPrivate) {
      throw new ToolSourceError('ssrf', 'Loopback MCP server hosts are not allowed');
    }
    return url;
  }

  const ipVersion = isIP(host);
  if (ipVersion === 4) {
    if (isMetadataIpv4(host)) {
      throw new ToolSourceError('ssrf', 'Cloud metadata addresses are not allowed');
    }
    if (!allowPrivate && isPrivateIpv4(host)) {
      throw new ToolSourceError('ssrf', 'Private network MCP server addresses are not allowed');
    }
    return url;
  }

  if (ipVersion === 6) {
    const groups = parseIpv6(host);
    if (!groups) {
      throw new ToolSourceError('validation', 'Invalid IPv6 address in MCP server URL');
    }
    if (isMetadataIpv6Groups(groups)) {
      throw new ToolSourceError('ssrf', 'Cloud metadata addresses are not allowed');
    }
    if (!allowPrivate && isPrivateIpv6Groups(groups)) {
      throw new ToolSourceError('ssrf', 'Private network MCP server addresses are not allowed');
    }
    return url;
  }

  return url;
}

/**
 * Validates an MCP server URL for SSRF safety. HTTPS is required unless
 * `allowPrivateNetwork` is set. Cloud metadata addresses stay blocked even when
 * private networks are allowed.
 */
export async function assertSafeMcpUrl(
  input: string,
  options: McpUrlSafetyOptions = {},
): Promise<URL> {
  const url = assertSafeMcpUrlSyntax(input, options);
  const host = normalizeHostname(url.hostname);
  const allowPrivate = options.allowPrivateNetwork === true;

  if (isIP(host) !== 0) return url;

  const resolver = options.lookup ?? defaultLookup;
  let addresses: ReadonlyArray<{ address: string; family: number }>;
  try {
    addresses = await resolver(host, { all: true, verbatim: true });
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    console.warn(`[mera/mcp] DNS lookup failed for MCP server host "${host}": ${message}`);
    throw new ToolSourceError('connection', `Could not resolve MCP server host "${host}"`, {
      details: { host },
    });
  }

  if (addresses.length === 0) {
    console.warn(`[mera/mcp] DNS lookup returned no addresses for MCP server host "${host}"`);
    throw new ToolSourceError('connection', `MCP server host "${host}" did not resolve`, {
      details: { host },
    });
  }

  for (const { address } of addresses) {
    if (isMetadataAddress(address)) {
      throw new ToolSourceError('ssrf', 'MCP server resolves to a cloud metadata address');
    }
    if (!allowPrivate && isPrivateAddress(address)) {
      throw new ToolSourceError('ssrf', 'MCP server resolves to a private network address');
    }
  }

  return url;
}

/**
 * Creates a fetch wrapper that validates every URL (including redirect targets),
 * uses `redirect: 'manual'`, validates redirects explicitly and applies a
 * headers wait timeout through `AbortSignal.any`.
 */
export function createSafeFetch(options: SafeFetchOptions = {}): SafeFetch {
  const baseFetch = options.fetch ?? fetch;
  const timeoutMs = options.timeoutMs ?? DEFAULT_FETCH_TIMEOUT_MS;
  const maxRedirects = options.maxRedirects ?? DEFAULT_MAX_REDIRECTS;
  const safetyOptions: McpUrlSafetyOptions = {};
  if (options.allowPrivateNetwork !== undefined) {
    safetyOptions.allowPrivateNetwork = options.allowPrivateNetwork;
  }
  if (options.lookup !== undefined) safetyOptions.lookup = options.lookup;

  return async (input, init = {}) => {
    const initialUrl = typeof input === 'string' ? input : input.toString();
    let currentUrl = await assertSafeMcpUrl(initialUrl, safetyOptions);

    const controller = new AbortController();
    const callerSignal = init.signal ?? undefined;
    const signals: AbortSignal[] = [controller.signal];
    if (callerSignal) signals.push(callerSignal);
    const combinedSignal = AbortSignal.any(signals);

    let timedOut = false;
    const timer = setTimeout(() => {
      timedOut = true;
      controller.abort(new Error('MCP request timed out'));
    }, timeoutMs);

    let method = (init.method ?? 'GET').toUpperCase();
    let body = init.body;
    const headers = new Headers(init.headers);
    let redirects = 0;

    try {
      while (true) {
        let response: Response;
        try {
          response = await baseFetch(currentUrl.toString(), {
            ...init,
            method,
            headers,
            body,
            redirect: 'manual',
            signal: combinedSignal,
          });
        } catch (error) {
          if (timedOut) {
            throw new ToolSourceError('timeout', `MCP request timed out after ${timeoutMs}ms`);
          }
          if (callerSignal?.aborted) throw error;
          const message = error instanceof Error ? error.message : String(error);
          console.warn(`[mera/mcp] MCP fetch failed: ${message}`);
          throw new ToolSourceError('connection', 'Failed to reach MCP server', {
            details: { cause: message.slice(0, 200) },
          });
        }

        const location = response.headers.get('location');
        if (response.status >= 300 && response.status < 400 && location) {
          if (redirects >= maxRedirects) {
            throw new ToolSourceError('ssrf', 'Too many redirects from MCP server');
          }
          let nextUrl: URL;
          try {
            nextUrl = new URL(location, currentUrl);
          } catch (error) {
            console.warn('[mera/mcp] MCP server returned an invalid redirect location');
            throw new ToolSourceError('ssrf', 'MCP server returned an invalid redirect');
          }
          try {
            currentUrl = await assertSafeMcpUrl(nextUrl.toString(), safetyOptions);
          } catch (error) {
            if (error instanceof ToolSourceError) {
              console.warn(`[mera/mcp] Blocked MCP redirect: ${error.message}`);
              throw new ToolSourceError('ssrf', 'MCP server redirected to a blocked address', {
                details: { reason: error.message },
              });
            }
            throw error;
          }
          redirects += 1;
          if (
            response.status === 303 ||
            ((response.status === 301 || response.status === 302) &&
              method !== 'GET' &&
              method !== 'HEAD')
          ) {
            method = 'GET';
            body = undefined;
            headers.delete('content-type');
            headers.delete('content-length');
          }
          await response.body?.cancel().catch((error: unknown) => {
            const message = error instanceof Error ? error.message : String(error);
            console.warn(`[mera/mcp] Failed to discard redirect response body: ${message}`);
          });
          continue;
        }

        return response;
      }
    } finally {
      clearTimeout(timer);
    }
  };
}

/** One-shot safe fetch using a fresh wrapper. */
export async function safeFetch(
  input: string | URL,
  init?: RequestInit,
  options?: SafeFetchOptions,
): Promise<Response> {
  return createSafeFetch(options)(input, init);
}
