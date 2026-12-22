import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { SSEClientTransport } from '@modelcontextprotocol/sdk/client/sse.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';
import { ToolListChangedNotificationSchema } from '@modelcontextprotocol/sdk/types.js';
import { ToolSourceError } from '@mera/tools';
import { isAuthError, toMcpError } from './errors';
import { assertSafeMcpUrl, createSafeFetch } from './ssrf';
import type {
  ConnectedMcpClient,
  McpConnectionSpec,
  McpConnector,
  McpHttpConnectionSpec,
  McpStdioConnectionSpec,
  McpStdioPolicy,
} from './types';

const CLIENT_INFO = { name: 'mera', version: '0.0.0' };

/** Minimal inherited environment for stdio servers; never spreads process.env. */
const CURATED_ENV_KEYS = [
  'PATH',
  'Path',
  'HOME',
  'USERPROFILE',
  'APPDATA',
  'LOCALAPPDATA',
  'SystemRoot',
  'SYSTEMROOT',
  'TEMP',
  'TMP',
  'ComSpec',
] as const;

export function buildCuratedEnv(extra?: Record<string, string>): Record<string, string> {
  const env: Record<string, string> = {};
  for (const key of CURATED_ENV_KEYS) {
    const value = process.env[key];
    if (value !== undefined && value !== '') env[key] = value;
  }
  if (extra !== undefined) {
    for (const [key, value] of Object.entries(extra)) {
      if (typeof key === 'string' && key.trim() !== '' && typeof value === 'string') {
        env[key] = value;
      }
    }
  }
  return env;
}

function commandBasename(command: string): string {
  const segment = command.replace(/\\/g, '/').split('/').pop() ?? command;
  return segment.toLowerCase().replace(/\.(cmd|exe|bat|ps1)$/, '');
}

export function isStdioCommandAllowed(command: string, allowedCommands: readonly string[]): boolean {
  if (command.trim() === '') return false;
  const base = commandBasename(command);
  return allowedCommands.some((allowed) => {
    const normalized = allowed.trim().toLowerCase();
    return normalized === base || normalized === command.trim().toLowerCase();
  });
}

export function assertStdioAllowed(
  spec: McpStdioConnectionSpec,
  policy: McpStdioPolicy | undefined,
): void {
  if (policy === undefined || policy.enabled !== true) {
    throw new ToolSourceError(
      'disabled',
      'stdio MCP servers are disabled on this deployment (set MCP_STDIO_ENABLED=true to opt in).',
      { retryable: false },
    );
  }
  if (!isStdioCommandAllowed(spec.command, policy.allowedCommands)) {
    throw new ToolSourceError(
      'validation',
      `MCP stdio command "${commandBasename(spec.command)}" is not in the allowlist.`,
      { retryable: false },
    );
  }
}

function normalizeHttpHeaders(headers: Record<string, string> | undefined): Record<string, string> {
  const result: Record<string, string> = {};
  if (headers === undefined) return result;
  for (const [key, value] of Object.entries(headers)) {
    if (typeof value === 'string' && value.trim() !== '') result[key] = value;
  }
  return result;
}

function sdkClient(transport: Parameters<Client['connect']>[0]) {
  const client = new Client(CLIENT_INFO, { capabilities: {} });
  return { client, transport };
}

function adaptClient(client: Client): ConnectedMcpClient {
  return {
    async listTools(options) {
      const result = await client.listTools(undefined, options);
      return {
        tools: result.tools.map((tool) => ({
          name: tool.name,
          ...(tool.title === undefined ? {} : { title: tool.title }),
          description: tool.description ?? '',
          inputSchema: tool.inputSchema as Record<string, unknown>,
          ...(tool.outputSchema === undefined
            ? {}
            : { outputSchema: tool.outputSchema as Record<string, unknown> }),
          ...(tool.annotations === undefined ? {} : { annotations: tool.annotations }),
        })),
      };
    },
    async callTool(params, options) {
      const result = await client.callTool(
        { name: params.name, arguments: params.arguments },
        undefined,
        options,
      );
      return result as Awaited<ReturnType<ConnectedMcpClient['callTool']>>;
    },
    onToolsChanged(handler) {
      client.setNotificationHandler(ToolListChangedNotificationSchema, async () => {
        handler();
      });
    },
    async close() {
      await client.close();
    },
  };
}

async function connectHttp(
  spec: McpHttpConnectionSpec,
  options: { allowPrivateNetwork?: boolean; timeoutMs: number },
): Promise<ConnectedMcpClient> {
  const allowPrivateNetwork = spec.allowPrivateNetwork ?? options.allowPrivateNetwork ?? false;
  const url = await assertSafeMcpUrl(spec.url, { allowPrivateNetwork });
  const headers = normalizeHttpHeaders(spec.headers);
  const safeFetch = createSafeFetch({
    allowPrivateNetwork,
    timeoutMs: Math.max(options.timeoutMs, 30_000),
  });

  const streamable = new StreamableHTTPClientTransport(url, {
    fetch: safeFetch,
    requestInit: { headers },
  });
  const { client } = sdkClient(streamable);
  try {
    await client.connect(streamable, { timeout: options.timeoutMs });
    return adaptClient(client);
  } catch (error) {
    await client.close().catch(() => {});
    if (isAuthError(error)) throw toMcpError(error, 'connect');
    if (error instanceof ToolSourceError) throw error;
  }

  // Legacy servers may still only expose the SSE transport.
  const sse = new SSEClientTransport(url, {
    fetch: safeFetch,
    requestInit: { headers },
    redirectPolicy: 'same-origin',
  });
  const { client: sseClient } = sdkClient(sse);
  try {
    await sseClient.connect(sse, { timeout: options.timeoutMs });
    return adaptClient(sseClient);
  } catch (error) {
    await sseClient.close().catch(() => {});
    throw toMcpError(error, 'connect');
  }
}

async function connectStdio(
  spec: McpStdioConnectionSpec,
  options: { stdio?: McpStdioPolicy; timeoutMs: number },
): Promise<ConnectedMcpClient> {
  assertStdioAllowed(spec, options.stdio);
  const transport = new StdioClientTransport({
    command: spec.command,
    args: spec.args ?? [],
    env: buildCuratedEnv(spec.env),
    ...(spec.cwd === undefined ? {} : { cwd: spec.cwd }),
    stderr: 'pipe',
  });
  const { client } = sdkClient(transport);
  try {
    await client.connect(transport, { timeout: options.timeoutMs });
    return adaptClient(client);
  } catch (error) {
    await client.close().catch(() => {});
    throw toMcpError(error, 'connect');
  }
}

/** Default connector backed by the official MCP SDK transports. */
export function createDefaultMcpConnector(options: {
  allowPrivateNetwork?: boolean;
  stdio?: McpStdioPolicy;
}): McpConnector {
  return async (spec: McpConnectionSpec, context) => {
    if (spec.transport === 'http') {
      return connectHttp(spec, {
        ...(options.allowPrivateNetwork === undefined
          ? {}
          : { allowPrivateNetwork: options.allowPrivateNetwork }),
        timeoutMs: context.timeoutMs,
      });
    }
    return connectStdio(spec, {
      ...(options.stdio === undefined ? {} : { stdio: options.stdio }),
      timeoutMs: context.timeoutMs,
    });
  };
}
