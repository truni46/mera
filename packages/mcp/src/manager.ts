import { createHash } from 'node:crypto';
import { ToolSourceError } from '@mera/tools';
import type { ToolArtifact } from '@mera/tools';
import { isStaleSessionError, toMcpError } from './errors';
import { createDefaultMcpConnector } from './transport';
import type {
  ConnectedMcpClient,
  McpClientManagerOptions,
  McpConnectionSpec,
  McpHttpConnectionSpec,
  McpServerTool,
  McpStdioConnectionSpec,
  McpStdioPolicy,
} from './types';

const DEFAULT_CONNECT_TIMEOUT_MS = 15_000;
const DEFAULT_TOOL_TIMEOUT_MS = 60_000;
const DEFAULT_MAX_OUTPUT_BYTES = 1_048_576;
const DEFAULT_SESSION_IDLE_TTL_MS = 300_000;
const DEFAULT_STDIO_ALLOWED_COMMANDS = ['npx', 'uvx', 'node', 'docker', 'bunx'] as const;
const DEFAULT_STDIO_IDLE_TTL_MS = 300_000;
const DEFAULT_STDIO_MAX_PROCESSES = 2;

interface ResolvedSpec {
  endpoint: string;
  fingerprint: string;
  spec: McpConnectionSpec;
}

interface CachedSession {
  key: string;
  owner: string;
  endpoint: string;
  spec: McpConnectionSpec;
  client: ConnectedMcpClient;
  tools: McpServerTool[] | null;
  lastUsedAt: number;
  activeCalls: number;
}

export interface McpNormalizedResult {
  output: string;
  error: boolean;
  artifacts?: ToolArtifact[];
}

export interface McpToolsChangedInfo {
  owner: string;
  endpoint: string;
  spec: McpConnectionSpec;
}

export interface McpManagerListenerOptions {
  onToolsChanged?: (info: McpToolsChangedInfo) => void;
}

function sha256(value: string): string {
  return createHash('sha256').update(value).digest('hex');
}

function normalizeHeaders(headers: Record<string, string> | undefined): Record<string, string> {
  const normalized: Record<string, string> = {};
  if (headers === undefined) return normalized;
  for (const [key, value] of Object.entries(headers)) {
    if (typeof value === 'string' && value !== '') normalized[key] = value;
  }
  return normalized;
}

function resolveSpec(spec: McpConnectionSpec): ResolvedSpec {
  if (spec.transport === 'http') {
    const url = spec.url.trim();
    const headers = normalizeHeaders(spec.headers);
    const headerPairs = Object.entries(headers)
      .map(([key, value]) => `${key.toLowerCase()}:${value}`)
      .sort();
    const fingerprint = sha256(JSON.stringify({ headers: headerPairs }));
    const http: McpHttpConnectionSpec = {
      transport: 'http',
      url,
      ...(Object.keys(headers).length === 0 ? {} : { headers }),
      ...(spec.allowPrivateNetwork === undefined
        ? {}
        : { allowPrivateNetwork: spec.allowPrivateNetwork }),
    };
    return { endpoint: url, fingerprint, spec: http };
  }
  const stdio: McpStdioConnectionSpec = {
    transport: 'stdio',
    command: spec.command,
    args: spec.args ?? [],
    ...(spec.env === undefined ? {} : { env: spec.env }),
    ...(spec.cwd === undefined ? {} : { cwd: spec.cwd }),
  };
  const fingerprint = sha256(
    JSON.stringify({
      command: stdio.command,
      args: stdio.args,
      env: Object.entries(stdio.env ?? {}).sort(([a], [b]) => a.localeCompare(b)),
      cwd: stdio.cwd ?? null,
    }),
  );
  return { endpoint: `stdio:${stdio.command}`, fingerprint, spec: stdio };
}

function requestOptions(
  timeoutMs: number,
  signal: AbortSignal | undefined,
): { timeout: number; signal?: AbortSignal } {
  if (signal === undefined) return { timeout: timeoutMs };
  return { timeout: timeoutMs, signal: AbortSignal.any([signal, AbortSignal.timeout(timeoutMs)]) };
}

function byteLength(text: string): number {
  return Buffer.byteLength(text, 'utf8');
}

function truncateToBytes(text: string, maxBytes: number): string {
  if (byteLength(text) <= maxBytes) return text;
  const suffix = '\n… (truncated)';
  const withSuffix = maxBytes > byteLength(suffix);
  const allowed = withSuffix ? maxBytes - byteLength(suffix) : Math.max(0, maxBytes);
  let result = '';
  let used = 0;
  for (const char of text) {
    const size = byteLength(char);
    if (used + size > allowed) break;
    result += char;
    used += size;
  }
  return withSuffix ? `${result}${suffix}` : result;
}

function safeStringify(value: unknown): string {
  try {
    return JSON.stringify(value);
  } catch (error) {
    return '[unserializable]';
  }
}

interface NormalizeOptions {
  maxOutputBytes: number;
}

/** Converts MCP content blocks + structuredContent into text and artifacts. */
export function normalizeMcpCallResult(
  result: {
    content?: ReadonlyArray<unknown>;
    structuredContent?: unknown;
    isError?: boolean;
  },
  options: NormalizeOptions,
): McpNormalizedResult {
  const texts: string[] = [];
  const artifacts: ToolArtifact[] = [];

  for (const block of result.content ?? []) {
    if (block === null || typeof block !== 'object') continue;
    const record = block as Record<string, unknown>;
    const type = typeof record.type === 'string' ? record.type : '';
    if (type === 'text' && typeof record.text === 'string') {
      texts.push(record.text);
    } else if (type === 'image' && typeof record.data === 'string') {
      const mimeType = typeof record.mimeType === 'string' ? record.mimeType : 'image/png';
      artifacts.push({ mimeType, url: `data:${mimeType};base64,${record.data}` });
    } else if (type === 'audio' && typeof record.data === 'string') {
      const mimeType = typeof record.mimeType === 'string' ? record.mimeType : 'audio/mpeg';
      artifacts.push({ mimeType, url: `data:${mimeType};base64,${record.data}` });
    } else if (type === 'resource' && record.resource !== null && typeof record.resource === 'object') {
      const resource = record.resource as Record<string, unknown>;
      const mimeType = typeof resource.mimeType === 'string' ? resource.mimeType : 'text/plain';
      const uri = typeof resource.uri === 'string' ? resource.uri : '';
      if (typeof resource.text === 'string') {
        texts.push(resource.text);
      } else if (typeof resource.blob === 'string') {
        artifacts.push({
          mimeType,
          ...(uri === '' ? {} : { name: uri }),
          url: `data:${mimeType};base64,${resource.blob}`,
        });
      } else if (uri !== '') {
        texts.push(`[resource: ${uri}]`);
      }
    } else if (type === 'resource_link') {
      const uri = typeof record.uri === 'string' ? record.uri : '';
      const name = typeof record.name === 'string' ? record.name : uri;
      texts.push(`[resource: ${name}${uri !== '' && uri !== name ? ` <${uri}>` : ''}]`);
    } else if (type === 'text' || type === 'image' || type === 'audio') {
      continue;
    } else {
      texts.push(safeStringify(block));
    }
  }

  let output = texts.join('\n\n');
  if (output === '' && result.structuredContent !== undefined) {
    output = safeStringify(result.structuredContent);
  }
  if (output === '' && artifacts.length > 0) {
    output = `(${artifacts.length} artifact${artifacts.length === 1 ? '' : 's'} attached)`;
  }
  if (output === '') output = '(empty result)';
  return {
    output: truncateToBytes(output, options.maxOutputBytes),
    error: result.isError === true,
    ...(artifacts.length === 0 ? {} : { artifacts }),
  };
}

function mapTools(raw: {
  tools: ReadonlyArray<{
    name: string;
    title?: string;
    description?: string;
    inputSchema: Record<string, unknown>;
    outputSchema?: Record<string, unknown>;
    annotations?: McpServerTool['annotations'];
  }>;
}): McpServerTool[] {
  return raw.tools.map((tool) => ({
    name: tool.name,
    ...(tool.title === undefined ? {} : { title: tool.title }),
    description: tool.description ?? '',
    inputSchema: tool.inputSchema,
    ...(tool.outputSchema === undefined ? {} : { outputSchema: tool.outputSchema }),
    ...(tool.annotations === undefined ? {} : { annotations: tool.annotations }),
  }));
}

/**
 * Caches MCP client sessions keyed by owner + endpoint + auth fingerprint.
 * Sessions are reused across turns, evicted after idle TTL, and reconnected
 * once when the server reports a stale session.
 */
export class McpClientManager {
  private readonly sessions = new Map<string, CachedSession>();
  private readonly connectTimeoutMs: number;
  private readonly toolTimeoutMs: number;
  private readonly maxOutputBytes: number;
  private readonly sessionIdleTtlMs: number;
  private readonly stdioPolicy: McpStdioPolicy;
  private readonly connector: NonNullable<McpClientManagerOptions['connect']>;
  private readonly now: () => number;
  private readonly listeners: McpManagerListenerOptions;

  constructor(options: McpClientManagerOptions = {}, listeners: McpManagerListenerOptions = {}) {
    this.connectTimeoutMs = options.connectTimeoutMs ?? DEFAULT_CONNECT_TIMEOUT_MS;
    this.toolTimeoutMs = options.toolTimeoutMs ?? DEFAULT_TOOL_TIMEOUT_MS;
    this.maxOutputBytes = options.maxOutputBytes ?? DEFAULT_MAX_OUTPUT_BYTES;
    this.sessionIdleTtlMs = options.sessionIdleTtlMs ?? DEFAULT_SESSION_IDLE_TTL_MS;
    this.stdioPolicy = options.stdio ?? {
      enabled: false,
      allowedCommands: [...DEFAULT_STDIO_ALLOWED_COMMANDS],
      idleTtlMs: DEFAULT_STDIO_IDLE_TTL_MS,
      maxProcesses: DEFAULT_STDIO_MAX_PROCESSES,
    };
    const allowPrivateNetwork = options.allowPrivateNetwork ?? false;
    this.connector =
      options.connect ??
      createDefaultMcpConnector({
        allowPrivateNetwork,
        stdio: this.stdioPolicy,
      });
    this.now = options.now ?? (() => Date.now());
    this.listeners = listeners;
  }

  private idleTtlFor(spec: McpConnectionSpec): number {
    return spec.transport === 'stdio' ? this.stdioPolicy.idleTtlMs : this.sessionIdleTtlMs;
  }

  private keyFor(owner: string, resolved: ResolvedSpec): string {
    return `${owner}\u0000${resolved.endpoint}\u0000${resolved.fingerprint}`;
  }

  private isExpired(session: CachedSession, now: number): boolean {
    if (session.activeCalls > 0) return false;
    return now - session.lastUsedAt > this.idleTtlFor(session.spec);
  }

  private async closeSession(session: CachedSession): Promise<void> {
    this.sessions.delete(session.key);
    try {
      await session.client.close();
    } catch (error) {
      // Closing an already closed session is harmless.
    }
  }

  private async evictExpired(): Promise<void> {
    const now = this.now();
    const expired: CachedSession[] = [];
    for (const session of this.sessions.values()) {
      if (this.isExpired(session, now)) expired.push(session);
    }
    for (const session of expired) {
      await this.closeSession(session);
    }
  }

  private activeStdioCount(): number {
    let count = 0;
    for (const session of this.sessions.values()) {
      if (session.spec.transport === 'stdio') count += 1;
    }
    return count;
  }

  private async ensureStdioCapacity(spec: McpConnectionSpec): Promise<void> {
    if (spec.transport !== 'stdio') return;
    const max = this.stdioPolicy.maxProcesses;
    if (this.activeStdioCount() < max) return;
    const stdioSessions = [...this.sessions.values()]
      .filter((session) => session.spec.transport === 'stdio' && session.activeCalls === 0)
      .sort((a, b) => a.lastUsedAt - b.lastUsedAt);
    for (const session of stdioSessions) {
      if (this.activeStdioCount() < max) break;
      await this.closeSession(session);
    }
    if (this.activeStdioCount() >= max) {
      throw new ToolSourceError(
        'connection',
        `Reached the limit of ${max} concurrent stdio MCP server processes.`,
        { retryable: false },
      );
    }
  }

  private async connect(
    resolved: ResolvedSpec,
    owner: string,
    key: string,
    signal: AbortSignal | undefined,
  ): Promise<CachedSession> {
    try {
      const client = await this.connector(resolved.spec, {
        ...(signal === undefined ? {} : { signal }),
        timeoutMs: this.connectTimeoutMs,
      });
      const session: CachedSession = {
        key,
        owner,
        endpoint: resolved.endpoint,
        spec: resolved.spec,
        client,
        tools: null,
        lastUsedAt: this.now(),
        activeCalls: 0,
      };
      client.onToolsChanged?.(() => {
        session.tools = null;
        this.listeners.onToolsChanged?.({
          owner: session.owner,
          endpoint: session.endpoint,
          spec: session.spec,
        });
      });
      this.sessions.set(key, session);
      return session;
    } catch (error) {
      throw toMcpError(error, 'connect');
    }
  }

  private async acquireSession(
    spec: McpConnectionSpec,
    owner: string,
    options: { forceNew?: boolean; signal?: AbortSignal } = {},
  ): Promise<{ session: CachedSession; key: string }> {
    const resolved = resolveSpec(spec);
    const key = this.keyFor(owner, resolved);
    const existing = this.sessions.get(key);
    if (existing !== undefined) {
      if (options.forceNew === true || this.isExpired(existing, this.now())) {
        await this.closeSession(existing);
      } else {
        existing.lastUsedAt = this.now();
        return { session: existing, key };
      }
    }
    await this.evictExpired();
    await this.ensureStdioCapacity(resolved.spec);
    const session = await this.connect(resolved, owner, key, options.signal);
    return { session, key };
  }

  private async withSession<T>(
    spec: McpConnectionSpec,
    owner: string,
    operation: string,
    run: (session: CachedSession, signal?: AbortSignal) => Promise<T>,
    options: { signal?: AbortSignal } = {},
  ): Promise<T> {
    const acquired = await this.acquireSession(spec, owner, options);
    acquired.session.activeCalls += 1;
    try {
      return await run(acquired.session, options.signal);
    } catch (error) {
      if (!isStaleSessionError(error)) throw toMcpError(error, operation);
    } finally {
      acquired.session.activeCalls -= 1;
      acquired.session.lastUsedAt = this.now();
    }

    // One retry after a stale/expired session: drop the cached client and reconnect.
    const previous = this.sessions.get(acquired.key);
    if (previous !== undefined) await this.closeSession(previous);
    const fresh = await this.acquireSession(spec, owner, {
      forceNew: true,
      ...(options.signal === undefined ? {} : { signal: options.signal }),
    });
    fresh.session.activeCalls += 1;
    try {
      return await run(fresh.session, options.signal);
    } catch (error) {
      throw toMcpError(error, operation);
    } finally {
      fresh.session.activeCalls -= 1;
      fresh.session.lastUsedAt = this.now();
    }
  }

  /** Lists all tools exposed by the server, using the cached list when fresh. */
  async listTools(
    spec: McpConnectionSpec,
    owner: string,
    options: { signal?: AbortSignal; forceRefresh?: boolean } = {},
  ): Promise<McpServerTool[]> {
    if (options.forceRefresh === true) {
      const resolved = resolveSpec(spec);
      const existing = this.sessions.get(this.keyFor(owner, resolved));
      if (existing !== undefined) await this.closeSession(existing);
    }
    return this.withSession(
      spec,
      owner,
      'tools/list',
      async (session, signal) => {
        if (session.tools !== null) return session.tools;
        const raw = await session.client.listTools(
          requestOptions(this.toolTimeoutMs, signal),
        );
        const tools = mapTools(raw);
        session.tools = tools;
        return tools;
      },
      options.signal === undefined ? {} : { signal: options.signal },
    );
  }

  /** Calls a tool, normalizing content blocks and retrying once on a stale session. */
  async callTool(
    spec: McpConnectionSpec,
    owner: string,
    name: string,
    args: Record<string, unknown>,
    options: { signal?: AbortSignal } = {},
  ): Promise<McpNormalizedResult> {
    return this.withSession(
      spec,
      owner,
      'tools/call',
      async (session, signal) => {
        const raw = await session.client.callTool(
          { name, arguments: args },
          requestOptions(this.toolTimeoutMs, signal),
        );
        return normalizeMcpCallResult(raw, { maxOutputBytes: this.maxOutputBytes });
      },
      options.signal === undefined ? {} : { signal: options.signal },
    );
  }

  /** Drops one cached session (used when auth headers change or keys rotate). */
  async invalidate(owner: string, endpoint?: string): Promise<void> {
    const targets = [...this.sessions.values()].filter(
      (session) =>
        session.owner === owner && (endpoint === undefined || session.endpoint === endpoint),
    );
    for (const session of targets) await this.closeSession(session);
  }

  /** Closes sessions past their idle TTL; called by the background job. */
  async evictIdle(): Promise<number> {
    const now = this.now();
    const expired = [...this.sessions.values()].filter((session) => this.isExpired(session, now));
    for (const session of expired) await this.closeSession(session);
    return expired.length;
  }

  /** Closes every cached session. */
  async dispose(): Promise<void> {
    const all = [...this.sessions.values()];
    for (const session of all) await this.closeSession(session);
  }

  get size(): number {
    return this.sessions.size;
  }
}
