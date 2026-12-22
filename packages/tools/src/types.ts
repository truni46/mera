/** Where a tool comes from: built-in, a native connector, or an MCP server. */
export type ToolSourceKind = 'builtin' | 'mcp' | 'connector';

/** What the runtime may do with a tool without asking the user. */
export type ToolPermission = 'auto' | 'needs_approval' | 'disabled';

/** Default permission by manifest category: reads run freely, writes/deletes ask. */
export function defaultPermissionForCategory(
  category: 'read' | 'write' | 'delete' | 'other',
): ToolPermission {
  return category === 'read' ? 'auto' : 'needs_approval';
}

/** Serializable tool metadata shared across builtin, connector and MCP sources. */
export interface ToolDescriptor {
  /** Wire name exposed to the model, e.g. `google-workspace____calendar_create_event`. */
  name: string;
  displayName?: string;
  description: string;
  /** JSON Schema for the arguments object. */
  parameters: Record<string, unknown>;
  source: ToolSourceKind;
  sourceId: string;
  /** Name used by the source itself (MCP tool name, connector tool name, builtin name). */
  originalName: string;
  permission: ToolPermission;
  /** Eligible for progressive-disclosure discovery; always-on tools set false. */
  discoverable?: boolean;
  metadata?: Record<string, unknown>;
}

export type ToolCategory = 'read' | 'write' | 'delete' | 'other';

export interface ToolArtifact {
  mimeType: string;
  name?: string;
  /** Data URL, stored file URL, or text payload. */
  url?: string;
  text?: string;
}

export interface ToolRunResult {
  output: string;
  error: boolean;
  status?: 'completed' | 'pending';
  retryable?: boolean;
  artifacts?: ToolArtifact[];
}

export type ToolExecuteResult = string | ToolRunResult;

/** Minimal call shape a tool sees; the agent runtime's ToolCall is assignable. */
export interface ToolCallLike {
  id: string;
  name: string;
  args: Record<string, unknown>;
}

export interface ToolExecuteContext {
  call: ToolCallLike;
  /** Host-specific runtime state (agent-runtime passes its ToolRunContext here). */
  context?: unknown;
  signal?: AbortSignal;
}

/**
 * A concrete tool an agent can call. `parameters` is JSON Schema, the same
 * shape a provider expects on the wire.
 */
export interface ToolDefinition {
  name: string;
  description: string;
  parameters: Record<string, unknown>;
  execute: (
    args: Record<string, unknown>,
    context?: ToolExecuteContext,
  ) => Promise<ToolExecuteResult> | ToolExecuteResult;
}

/** Standard LLM tool wire shape (kept independent from any provider SDK). */
export interface LLMToolDefinition {
  name: string;
  description: string;
  parameters: Record<string, unknown>;
}

export function toLLMToolDefinitions(
  definitions: readonly ToolDefinition[],
): LLMToolDefinition[] {
  return definitions.map((definition) => ({
    name: definition.name,
    description: definition.description,
    parameters: definition.parameters,
  }));
}

/** Context handed to a ToolSource by the gateway; never contains secrets. */
export interface ToolSourceContext {
  userId: string;
  signal?: AbortSignal;
  /** Free-form host metadata (conversationId, agentId, ...). */
  metadata?: Record<string, unknown>;
}

/**
 * A ToolSource lists descriptors and runs a call. Every source (builtin,
 * native connector, MCP) implements this; the gateway enforces policy.
 */
export interface ToolSource {
  readonly kind: ToolSourceKind;
  readonly id: string;
  listTools(ctx: ToolSourceContext): Promise<ToolDescriptor[]>;
  execute(
    descriptor: ToolDescriptor,
    args: Record<string, unknown>,
    ctx: ToolSourceContext,
  ): Promise<ToolExecuteResult>;
}
