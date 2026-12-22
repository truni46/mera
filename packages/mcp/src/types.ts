/** Transport kinds supported by the MCP client. */
export type McpTransportKind = 'http' | 'stdio';

export interface McpHttpConnectionSpec {
  transport: 'http';
  url: string;
  headers?: Record<string, string>;
  /** Allows localhost/private network targets for self-hosted deployments. */
  allowPrivateNetwork?: boolean;
}

export interface McpStdioConnectionSpec {
  transport: 'stdio';
  command: string;
  args?: string[];
  /** Extra environment variables merged over the curated minimal base env. */
  env?: Record<string, string>;
  cwd?: string;
}

export type McpConnectionSpec = McpHttpConnectionSpec | McpStdioConnectionSpec;

export interface McpServerTool {
  name: string;
  title?: string;
  description: string;
  inputSchema: Record<string, unknown>;
  outputSchema?: Record<string, unknown>;
  annotations?: {
    readOnlyHint?: boolean;
    destructiveHint?: boolean;
    idempotentHint?: boolean;
    openWorldHint?: boolean;
  };
}

export interface McpStdioPolicy {
  enabled: boolean;
  allowedCommands: readonly string[];
  idleTtlMs: number;
  maxProcesses: number;
}

export interface McpClientManagerOptions {
  connectTimeoutMs?: number;
  toolTimeoutMs?: number;
  maxOutputBytes?: number;
  sessionIdleTtlMs?: number;
  stdio?: McpStdioPolicy;
  allowPrivateNetwork?: boolean;
  /** Test seam: replaces the real SDK connection setup. */
  connect?: McpConnector;
  now?: () => number;
}

export interface McpToolCallOutcome {
  output: string;
  isError: boolean;
}

/** Connects an SDK client matching the spec. The transport is owned by it. */
export type McpConnector = (
  spec: McpConnectionSpec,
  context: { signal?: AbortSignal; timeoutMs: number },
) => Promise<ConnectedMcpClient>;

export interface ConnectedMcpClient {
  listTools(options?: { timeout?: number; signal?: AbortSignal }): Promise<{
    tools: ReadonlyArray<{
      name: string;
      title?: string;
      description?: string;
      inputSchema: Record<string, unknown>;
      outputSchema?: Record<string, unknown>;
      annotations?: McpServerTool['annotations'];
    }>;
  }>;
  callTool(
    params: { name: string; arguments: Record<string, unknown> },
    options?: { timeout?: number; signal?: AbortSignal },
  ): Promise<{
    content?: ReadonlyArray<unknown>;
    structuredContent?: unknown;
    isError?: boolean;
  }>;
  onToolsChanged?(handler: () => void): void;
  close(): Promise<void>;
}
