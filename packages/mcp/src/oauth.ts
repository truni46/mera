import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';
import { isIP } from 'node:net';
import { ToolSourceError } from '@mera/tools';
import { isPrivateAddress } from './ssrf';
import type { ToolErrorCode } from '@mera/tools';

export interface McpOAuthDiscoveryOptions {
  fetch?: typeof fetch;
  timeoutMs?: number;
}

export interface McpOAuthMetadata {
  authorizationServerUrl: string;
  authorizationEndpoint: string;
  tokenEndpoint: string;
  registrationEndpoint?: string;
  scopesSupported?: string[];
  supportsCimd: boolean;
  tokenEndpointAuthMethodsSupported?: string[];
}

export interface ParsedWwwAuthenticate {
  scheme?: string;
  resourceMetadata?: string;
  scope?: string;
  error?: string;
}

export type McpOAuthClientScheme =
  | 'pre_registration'
  | 'client_id_metadata_document'
  | 'dcr';

export interface McpOAuthClient {
  clientId: string;
  clientSecret?: string;
  scheme: McpOAuthClientScheme;
}

export interface ResolveMcpOAuthClientOptions {
  existingClientId?: string;
  existingClientSecret?: string;
  appUrl?: string;
  /** Stored scheme to keep when reusing an existing client id. */
  scheme?: McpOAuthClientScheme;
  fetch?: typeof fetch;
  timeoutMs?: number;
}

export interface McpClientMetadataDocument {
  client_id: string;
  client_name: string;
  redirect_uris: string[];
  grant_types: string[];
  response_types: string[];
  token_endpoint_auth_method: 'none';
}

export interface PkcePair {
  codeVerifier: string;
  codeChallenge: string;
  codeChallengeMethod: 'S256';
}

export interface McpAuthorizationUrlOptions {
  authorizationEndpoint: string;
  clientId: string;
  redirectUri: string;
  state: string;
  codeChallenge?: string;
  codeVerifier?: string;
  scope?: string | readonly string[];
  resource?: string;
  extraParams?: Record<string, string>;
}

export interface McpOAuthTokens {
  accessToken: string;
  tokenType: string;
  expiresAt?: number;
  refreshToken?: string;
  scope?: string;
}

export interface McpTokenRequestOptions {
  tokenEndpoint: string;
  clientId: string;
  clientSecret?: string;
  fetch?: typeof fetch;
  timeoutMs?: number;
  resource?: string;
}

export interface ExchangeMcpAuthorizationCodeOptions extends McpTokenRequestOptions {
  code: string;
  codeVerifier: string;
  redirectUri: string;
}

export interface RefreshMcpAccessTokenOptions extends McpTokenRequestOptions {
  refreshToken: string;
  scope?: string;
}

const DEFAULT_DISCOVERY_TIMEOUT_MS = 5_000;
const DEFAULT_TOKEN_TIMEOUT_MS = 10_000;
const CONNECTOR_CLIENT_METADATA_PATH = '/oauth/connector/client-metadata.json';
const CONNECTOR_OAUTH_CALLBACK_PATH = '/webapi/connectors/oauth/callback';
const CONNECTOR_GRANT_TYPES = ['authorization_code', 'refresh_token'];
const CONNECTOR_RESPONSE_TYPES = ['code'];

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function stringArray(value: unknown): string[] | undefined {
  if (!Array.isArray(value)) return undefined;
  const strings = value.filter(
    (item): item is string => typeof item === 'string' && item.trim() !== '',
  );
  return strings.length > 0 ? strings : undefined;
}

function safeErrorMessage(error: unknown): string {
  const raw = error instanceof Error ? error.message : String(error);
  return raw
    .replace(/Bearer\s+[A-Za-z0-9._~+/=-]+/gi, 'Bearer [redacted]')
    .replace(/((?:authorization|api[_-]?key|token|secret|password)["']?\s*[:=]\s*["']?)[^\s,"']+/gi, '$1[redacted]')
    .slice(0, 300);
}

function safeUrlForLog(url: string): string {
  try {
    const parsed = new URL(url);
    return `${parsed.origin}${parsed.pathname}`;
  } catch {
    return '[invalid url]';
  }
}

function normalizeAppUrl(appUrl: string): string {
  let parsed: URL;
  try {
    parsed = new URL(appUrl);
  } catch (error) {
    console.warn('[mera/mcp] Invalid application URL for MCP OAuth client');
    throw new ToolSourceError('validation', 'Invalid application URL');
  }
  if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
    throw new ToolSourceError('validation', 'Application URL must use http or https');
  }
  const pathname = parsed.pathname.replace(/\/+$/, '');
  return `${parsed.origin}${pathname === '/' ? '' : pathname}`;
}

/** Public HTTPS app URLs are eligible for Client ID Metadata Documents. */
export function isPublicHttpsAppUrl(appUrl: string | undefined): boolean {
  if (!appUrl) return false;
  let url: URL;
  try {
    url = new URL(appUrl);
  } catch (error) {
    return false;
  }
  if (url.protocol !== 'https:') return false;
  const host = url.hostname.replace(/^\[|\]$/g, '').toLowerCase().replace(/\.+$/, '');
  if (host === '' || host === 'localhost' || host.endsWith('.localhost')) return false;
  if (host.endsWith('.local') || host.endsWith('.internal') || host.endsWith('.home.arpa')) {
    return false;
  }
  if (isIP(host) !== 0) return !isPrivateAddress(host);
  return host.includes('.');
}

/** Parses `resource_metadata`, `scope` and `error` parameters from WWW-Authenticate. */
export function parseWwwAuthenticate(header: string | null | undefined): ParsedWwwAuthenticate {
  if (!header) return {};
  const result: ParsedWwwAuthenticate = {};
  const schemeMatch = /^\s*([A-Za-z][A-Za-z0-9_-]*)/.exec(header);
  if (schemeMatch) result.scheme = schemeMatch[1];
  const parameterPattern = /([A-Za-z_][A-Za-z0-9_-]*)\s*=\s*(?:"((?:[^"\\]|\\.)*)"|([^\s,]+))/g;
  let match: RegExpExecArray | null;
  while ((match = parameterPattern.exec(header)) !== null) {
    const key = (match[1] ?? '').toLowerCase();
    const value = (match[2] ?? match[3] ?? '').replace(/\\(.)/g, '$1');
    if (key === 'resource_metadata' && result.resourceMetadata === undefined) {
      result.resourceMetadata = value;
    } else if (key === 'scope' && result.scope === undefined) {
      result.scope = value;
    } else if (key === 'error' && result.error === undefined) {
      result.error = value;
    }
  }
  return result;
}

function protectedResourceMetadataCandidates(mcpUrl: URL): string[] {
  const pathname = mcpUrl.pathname.replace(/\/+$/, '');
  const candidates = [
    `${mcpUrl.origin}/.well-known/oauth-protected-resource${pathname === '' || pathname === '/' ? '' : pathname}`,
    `${mcpUrl.origin}/.well-known/oauth-protected-resource`,
  ];
  return [...new Set(candidates)];
}

function authorizationServerMetadataCandidates(authorizationServerUrl: URL): string[] {
  const origin = authorizationServerUrl.origin;
  const pathname = authorizationServerUrl.pathname.replace(/\/+$/, '');
  const candidates: string[] = [];
  if (pathname === '' || pathname === '/') {
    candidates.push(`${origin}/.well-known/oauth-authorization-server`);
  } else {
    candidates.push(`${origin}/.well-known/oauth-authorization-server${pathname}`);
    candidates.push(`${origin}/.well-known/oauth-authorization-server`);
    candidates.push(`${origin}${pathname}/.well-known/oauth-authorization-server`);
  }
  candidates.push(`${origin}/.well-known/openid-configuration`);
  if (pathname !== '' && pathname !== '/') {
    candidates.push(`${origin}${pathname}/.well-known/openid-configuration`);
  }
  return [...new Set(candidates)];
}

async function fetchJson(
  url: string,
  fetchImpl: typeof fetch,
  timeoutMs: number,
): Promise<unknown | null> {
  try {
    const response = await fetchImpl(url, {
      method: 'GET',
      headers: { accept: 'application/json' },
      signal: AbortSignal.timeout(timeoutMs),
    });
    if (!response.ok) {
      await response.body?.cancel().catch((error: unknown) => {
        console.warn(
          `[mera/mcp] Failed to discard OAuth discovery response body: ${safeErrorMessage(error)}`,
        );
      });
      return null;
    }
    return (await response.json()) as unknown;
  } catch (error) {
    console.warn(
      `[mera/mcp] OAuth discovery request failed for ${safeUrlForLog(url)}: ${safeErrorMessage(error)}`,
    );
    return null;
  }
}

async function probeWwwAuthenticate(
  mcpUrl: string,
  fetchImpl: typeof fetch,
  timeoutMs: number,
): Promise<ParsedWwwAuthenticate> {
  try {
    const response = await fetchImpl(mcpUrl, {
      method: 'GET',
      headers: { accept: 'application/json, text/event-stream' },
      redirect: 'manual',
      signal: AbortSignal.timeout(timeoutMs),
    });
    const header = response.headers.get('www-authenticate');
    await response.body?.cancel().catch((error: unknown) => {
      console.warn(
        `[mera/mcp] Failed to discard OAuth probe response body: ${safeErrorMessage(error)}`,
      );
    });
    return parseWwwAuthenticate(header);
  } catch (error) {
    console.warn(
      `[mera/mcp] OAuth probe of MCP server failed: ${safeErrorMessage(error)}`,
    );
    return {};
  }
}

function resolveEndpoint(value: unknown, baseUrl: string): string | null {
  if (typeof value !== 'string' || value.trim() === '') return null;
  try {
    const resolved = new URL(value, baseUrl);
    if (resolved.protocol !== 'https:' && resolved.protocol !== 'http:') return null;
    return resolved.toString();
  } catch (error) {
    return null;
  }
}

function buildOAuthMetadata(
  record: Record<string, unknown>,
  authorizationServerUrl: string,
  fallbackScopes: string[] | undefined,
): McpOAuthMetadata | null {
  const authorizationEndpoint = resolveEndpoint(record.authorization_endpoint, authorizationServerUrl);
  const tokenEndpoint = resolveEndpoint(record.token_endpoint, authorizationServerUrl);
  if (!authorizationEndpoint || !tokenEndpoint) return null;

  const registrationEndpoint = resolveEndpoint(
    record.registration_endpoint,
    authorizationServerUrl,
  );
  const issuer =
    typeof record.issuer === 'string' && record.issuer.trim() !== ''
      ? record.issuer.trim()
      : authorizationServerUrl;
  const scopesSupported = stringArray(record.scopes_supported) ?? fallbackScopes;
  const tokenEndpointAuthMethodsSupported = stringArray(
    record.token_endpoint_auth_methods_supported,
  );

  return {
    authorizationServerUrl: issuer,
    authorizationEndpoint,
    tokenEndpoint,
    ...(registrationEndpoint ? { registrationEndpoint } : {}),
    ...(scopesSupported ? { scopesSupported } : {}),
    supportsCimd: record.client_id_metadata_document_supported === true,
    ...(tokenEndpointAuthMethodsSupported ? { tokenEndpointAuthMethodsSupported } : {}),
  };
}

/**
 * Discovers MCP OAuth metadata following RFC 9728 protected resource metadata
 * and RFC 8414 authorization server metadata. Returns `null` when discovery
 * fails or the server is not usable; only an invalid MCP URL throws.
 */
export async function discoverMcpOAuth(
  mcpUrl: string,
  options: McpOAuthDiscoveryOptions = {},
): Promise<McpOAuthMetadata | null> {
  let parsedUrl: URL;
  try {
    parsedUrl = new URL(mcpUrl);
  } catch (error) {
    console.warn('[mera/mcp] Invalid MCP URL for OAuth discovery');
    throw new ToolSourceError('validation', 'Invalid MCP server URL for OAuth discovery');
  }
  if (parsedUrl.protocol !== 'https:' && parsedUrl.protocol !== 'http:') {
    throw new ToolSourceError('validation', 'MCP OAuth discovery requires an http(s) URL');
  }

  const fetchImpl = options.fetch ?? fetch;
  const timeoutMs = options.timeoutMs ?? DEFAULT_DISCOVERY_TIMEOUT_MS;
  const probe = await probeWwwAuthenticate(parsedUrl.toString(), fetchImpl, timeoutMs);

  let resourceScopes = probe.scope
    ? probe.scope.split(/\s+/).filter((scope) => scope !== '')
    : undefined;
  const resourceMetadataCandidates: string[] = [];
  if (probe.resourceMetadata) {
    try {
      resourceMetadataCandidates.push(new URL(probe.resourceMetadata, parsedUrl).toString());
    } catch (error) {
      console.warn('[mera/mcp] Ignoring invalid resource_metadata URL in WWW-Authenticate');
    }
  }
  resourceMetadataCandidates.push(...protectedResourceMetadataCandidates(parsedUrl));

  let resourceMetadata: Record<string, unknown> | null = null;
  for (const candidate of resourceMetadataCandidates) {
    const body = await fetchJson(candidate, fetchImpl, timeoutMs);
    if (isRecord(body)) {
      resourceMetadata = body;
      const scopes = stringArray(body.scopes_supported);
      if (scopes) resourceScopes = scopes;
      break;
    }
  }

  let authorizationServers: string[] = [];
  if (resourceMetadata) {
    authorizationServers = stringArray(resourceMetadata.authorization_servers) ?? [];
  }
  if (authorizationServers.length === 0) authorizationServers = [parsedUrl.origin];

  for (const serverUrlString of authorizationServers) {
    let serverUrl: URL;
    try {
      serverUrl = new URL(serverUrlString);
    } catch (error) {
      console.warn('[mera/mcp] Ignoring invalid authorization server URL in MCP OAuth metadata');
      continue;
    }
    if (serverUrl.protocol !== 'https:' && serverUrl.protocol !== 'http:') continue;
    for (const candidate of authorizationServerMetadataCandidates(serverUrl)) {
      const body = await fetchJson(candidate, fetchImpl, timeoutMs);
      if (!isRecord(body)) continue;
      const metadata = buildOAuthMetadata(body, serverUrl.toString(), resourceScopes);
      if (metadata) return metadata;
    }
  }

  return null;
}

/** Client metadata document served at `/oauth/connector/client-metadata.json`. */
export function buildConnectorClientMetadata(appUrl: string): McpClientMetadataDocument {
  const base = normalizeAppUrl(appUrl);
  return {
    client_id: `${base}${CONNECTOR_CLIENT_METADATA_PATH}`,
    client_name: 'Mera',
    redirect_uris: [`${base}${CONNECTOR_OAUTH_CALLBACK_PATH}`],
    grant_types: [...CONNECTOR_GRANT_TYPES],
    response_types: [...CONNECTOR_RESPONSE_TYPES],
    token_endpoint_auth_method: 'none',
  };
}

/**
 * Resolves the OAuth client to use for an MCP server:
 * pre-registered client -> CIMD (public HTTPS app URL only) -> DCR.
 */
export async function resolveMcpOAuthClient(
  metadata: McpOAuthMetadata,
  options: ResolveMcpOAuthClientOptions = {},
): Promise<McpOAuthClient> {
  const existingClientId = options.existingClientId?.trim();
  if (existingClientId) {
    const existingClientSecret = options.existingClientSecret?.trim();
    return {
      clientId: existingClientId,
      ...(existingClientSecret ? { clientSecret: existingClientSecret } : {}),
      scheme: options.scheme ?? 'pre_registration',
    };
  }

  const appUrl = options.appUrl;
  if (metadata.supportsCimd && appUrl && isPublicHttpsAppUrl(appUrl)) {
    const base = normalizeAppUrl(appUrl);
    return {
      clientId: `${base}${CONNECTOR_CLIENT_METADATA_PATH}`,
      scheme: 'client_id_metadata_document',
    };
  }

  if (!metadata.registrationEndpoint) {
    throw new ToolSourceError(
      'validation',
      'MCP authorization server does not support dynamic client registration',
    );
  }
  if (!appUrl) {
    throw new ToolSourceError(
      'validation',
      'Application URL is required for MCP OAuth client registration',
    );
  }

  const base = normalizeAppUrl(appUrl);
  const authMethods = metadata.tokenEndpointAuthMethodsSupported;
  const tokenEndpointAuthMethod: 'none' | 'client_secret_post' =
    authMethods &&
    authMethods.length > 0 &&
    !authMethods.includes('none') &&
    authMethods.includes('client_secret_post')
      ? 'client_secret_post'
      : 'none';

  const fetchImpl = options.fetch ?? fetch;
  const timeoutMs = options.timeoutMs ?? DEFAULT_TOKEN_TIMEOUT_MS;
  let response: Response;
  try {
    response = await fetchImpl(metadata.registrationEndpoint, {
      method: 'POST',
      headers: { accept: 'application/json', 'content-type': 'application/json' },
      body: JSON.stringify({
        client_name: 'Mera',
        redirect_uris: [`${base}${CONNECTOR_OAUTH_CALLBACK_PATH}`],
        grant_types: [...CONNECTOR_GRANT_TYPES],
        response_types: [...CONNECTOR_RESPONSE_TYPES],
        token_endpoint_auth_method: tokenEndpointAuthMethod,
      }),
      signal: AbortSignal.timeout(timeoutMs),
    });
  } catch (error) {
    console.warn(
      `[mera/mcp] Dynamic client registration request failed: ${safeErrorMessage(error)}`,
    );
    throw new ToolSourceError('connection', 'Failed to register MCP OAuth client');
  }

  let payload: unknown = null;
  try {
    payload = (await response.json()) as unknown;
  } catch (error) {
    console.warn(
      `[mera/mcp] Dynamic client registration returned non-JSON: ${safeErrorMessage(error)}`,
    );
  }

  if (!response.ok) {
    console.warn(`[mera/mcp] Dynamic client registration rejected with status ${response.status}`);
    throw new ToolSourceError(
      response.status === 429 ? 'rate_limit' : 'validation',
      `MCP OAuth client registration failed (status ${response.status})`,
      { details: { status: response.status } },
    );
  }

  const record = isRecord(payload) ? payload : null;
  const clientId = typeof record?.client_id === 'string' ? record.client_id.trim() : '';
  if (clientId === '') {
    throw new ToolSourceError(
      'validation',
      'MCP OAuth client registration response did not include a client_id',
    );
  }
  const clientSecret =
    typeof record?.client_secret === 'string' && record.client_secret !== ''
      ? record.client_secret
      : undefined;
  return {
    clientId,
    ...(clientSecret ? { clientSecret } : {}),
    scheme: 'dcr',
  };
}

export function createCodeVerifier(byteLength = 32): string {
  return randomBytes(byteLength).toString('base64url');
}

export function createCodeChallenge(codeVerifier: string): string {
  return createHash('sha256').update(codeVerifier).digest('base64url');
}

export function createPkcePair(): PkcePair {
  const codeVerifier = createCodeVerifier();
  return {
    codeVerifier,
    codeChallenge: createCodeChallenge(codeVerifier),
    codeChallengeMethod: 'S256',
  };
}

export function generateOAuthState(): string {
  return randomBytes(32).toString('base64url');
}

export function oauthStateEquals(expected: string, actual: string | null | undefined): boolean {
  if (expected === '' || typeof actual !== 'string' || actual === '') return false;
  const expectedBuffer = Buffer.from(expected, 'utf8');
  const actualBuffer = Buffer.from(actual, 'utf8');
  if (expectedBuffer.length !== actualBuffer.length) return false;
  return timingSafeEqual(expectedBuffer, actualBuffer);
}

/** Builds the authorization URL with PKCE (S256) and optional RFC 8707 resource. */
export function buildMcpAuthorizationUrl(options: McpAuthorizationUrlOptions): string {
  let url: URL;
  try {
    url = new URL(options.authorizationEndpoint);
  } catch (error) {
    console.warn('[mera/mcp] Invalid OAuth authorization endpoint');
    throw new ToolSourceError('validation', 'Invalid OAuth authorization endpoint');
  }
  if (url.protocol !== 'https:' && url.protocol !== 'http:') {
    throw new ToolSourceError('validation', 'OAuth authorization endpoint must use http or https');
  }
  if (!options.clientId) {
    throw new ToolSourceError('validation', 'OAuth client id is required');
  }
  if (!options.redirectUri) {
    throw new ToolSourceError('validation', 'OAuth redirect URI is required');
  }
  if (!options.state) {
    throw new ToolSourceError('validation', 'OAuth state is required');
  }
  const codeChallenge =
    options.codeChallenge ??
    (options.codeVerifier ? createCodeChallenge(options.codeVerifier) : undefined);
  if (!codeChallenge) {
    throw new ToolSourceError('validation', 'PKCE code challenge or verifier is required');
  }

  url.searchParams.set('response_type', 'code');
  url.searchParams.set('client_id', options.clientId);
  url.searchParams.set('redirect_uri', options.redirectUri);
  url.searchParams.set('state', options.state);
  url.searchParams.set('code_challenge', codeChallenge);
  url.searchParams.set('code_challenge_method', 'S256');

  if (options.scope !== undefined) {
    const scope =
      typeof options.scope === 'string'
        ? options.scope.trim()
        : options.scope
            .map((item) => item.trim())
            .filter((item) => item !== '')
            .join(' ');
    if (scope !== '') url.searchParams.set('scope', scope);
  }
  if (options.resource) url.searchParams.set('resource', options.resource);
  if (options.extraParams) {
    for (const [key, value] of Object.entries(options.extraParams)) {
      if (!url.searchParams.has(key)) url.searchParams.set(key, value);
    }
  }
  return url.toString();
}

function parseTokenResponse(
  record: Record<string, unknown>,
  fallbackRefreshToken?: string,
): McpOAuthTokens {
  const accessToken = typeof record.access_token === 'string' ? record.access_token : '';
  if (accessToken === '') {
    throw new ToolSourceError(
      'validation',
      'MCP OAuth token response did not include an access_token',
    );
  }
  const tokenType =
    typeof record.token_type === 'string' && record.token_type.trim() !== ''
      ? record.token_type.trim()
      : 'Bearer';
  const expiresInRaw = record.expires_in;
  const expiresIn =
    typeof expiresInRaw === 'number'
      ? expiresInRaw
      : typeof expiresInRaw === 'string' && /^\d+$/.test(expiresInRaw)
        ? Number(expiresInRaw)
        : undefined;
  const expiresAt =
    expiresIn !== undefined && Number.isFinite(expiresIn) && expiresIn >= 0
      ? Date.now() + expiresIn * 1000
      : undefined;
  const refreshToken =
    typeof record.refresh_token === 'string' && record.refresh_token !== ''
      ? record.refresh_token
      : fallbackRefreshToken;
  const scope = typeof record.scope === 'string' && record.scope !== '' ? record.scope : undefined;
  return {
    accessToken,
    tokenType,
    ...(expiresAt !== undefined ? { expiresAt } : {}),
    ...(refreshToken ? { refreshToken } : {}),
    ...(scope ? { scope } : {}),
  };
}

async function postTokenRequest(params: {
  tokenEndpoint: string;
  form: Record<string, string>;
  fetchImpl: typeof fetch;
  timeoutMs: number;
  operation: string;
}): Promise<Record<string, unknown>> {
  const { tokenEndpoint, form, fetchImpl, timeoutMs, operation } = params;
  let response: Response;
  try {
    response = await fetchImpl(tokenEndpoint, {
      method: 'POST',
      headers: { accept: 'application/json', 'content-type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams(form).toString(),
      signal: AbortSignal.timeout(timeoutMs),
    });
  } catch (error) {
    console.warn(`[mera/mcp] MCP OAuth ${operation} request failed: ${safeErrorMessage(error)}`);
    throw new ToolSourceError('connection', `Failed to reach MCP OAuth token endpoint during ${operation}`);
  }

  let payload: unknown = null;
  try {
    payload = (await response.json()) as unknown;
  } catch (error) {
    console.warn(
      `[mera/mcp] MCP OAuth ${operation} returned non-JSON: ${safeErrorMessage(error)}`,
    );
  }
  const record = isRecord(payload) ? payload : null;

  if (!response.ok) {
    const oauthError = typeof record?.error === 'string' ? record.error : undefined;
    const status = response.status;
    console.warn(
      `[mera/mcp] MCP OAuth ${operation} rejected (status ${status}${oauthError ? `, error ${oauthError}` : ''})`,
    );
    const authError =
      oauthError === 'invalid_grant' ||
      oauthError === 'invalid_client' ||
      oauthError === 'unauthorized_client' ||
      oauthError === 'access_denied' ||
      oauthError === 'invalid_token' ||
      status === 401 ||
      status === 403;
    let code: ToolErrorCode;
    if (authError) {
      code = 'authorization';
    } else if (status === 429) {
      code = 'rate_limit';
    } else if (status >= 500) {
      code = 'connection';
    } else {
      code = 'validation';
    }
    throw new ToolSourceError(
      code,
      `MCP OAuth ${operation} failed (${oauthError ?? `status ${status}`})`,
      {
        ...(code === 'authorization' ? { retryable: false } : {}),
        details: { status, ...(oauthError ? { oauthError } : {}) },
      },
    );
  }

  if (!record) {
    throw new ToolSourceError('validation', `MCP OAuth ${operation} returned an invalid response`);
  }
  return record;
}

export async function exchangeMcpAuthorizationCode(
  options: ExchangeMcpAuthorizationCodeOptions,
): Promise<McpOAuthTokens> {
  const form: Record<string, string> = {
    grant_type: 'authorization_code',
    code: options.code,
    redirect_uri: options.redirectUri,
    client_id: options.clientId,
    code_verifier: options.codeVerifier,
  };
  if (options.clientSecret) form.client_secret = options.clientSecret;
  if (options.resource) form.resource = options.resource;
  const record = await postTokenRequest({
    tokenEndpoint: options.tokenEndpoint,
    form,
    fetchImpl: options.fetch ?? fetch,
    timeoutMs: options.timeoutMs ?? DEFAULT_TOKEN_TIMEOUT_MS,
    operation: 'token exchange',
  });
  return parseTokenResponse(record);
}

export async function refreshMcpAccessToken(
  options: RefreshMcpAccessTokenOptions,
): Promise<McpOAuthTokens> {
  const form: Record<string, string> = {
    grant_type: 'refresh_token',
    refresh_token: options.refreshToken,
    client_id: options.clientId,
  };
  if (options.clientSecret) form.client_secret = options.clientSecret;
  if (options.resource) form.resource = options.resource;
  if (options.scope) form.scope = options.scope;
  const record = await postTokenRequest({
    tokenEndpoint: options.tokenEndpoint,
    form,
    fetchImpl: options.fetch ?? fetch,
    timeoutMs: options.timeoutMs ?? DEFAULT_TOKEN_TIMEOUT_MS,
    operation: 'token refresh',
  });
  return parseTokenResponse(record, options.refreshToken);
}
