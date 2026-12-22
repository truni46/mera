import type {
  ToolDefinition,
  ToolDescriptor,
  ToolRunResult,
  ToolSource,
  ToolSourceContext,
} from '@mera/tools';

/** Grants a source's tools to one turn. Omitted `toolNames` grants every enabled tool. */
export interface ToolGrant {
  sourceId: string;
  /** Matches `descriptor.name` or `descriptor.originalName`. */
  toolNames?: readonly string[];
}

/** Lifecycle hooks around a tool call; metadata only, never args or output. */
export interface ToolRuntimeHooks {
  beforeExecute?(descriptor: ToolDescriptor, ctx: ToolSourceContext): Promise<void> | void;
  afterExecute?(info: {
    descriptor: ToolDescriptor;
    ctx: ToolSourceContext;
    result: ToolRunResult;
    durationMs: number;
    error?: unknown;
  }): Promise<void> | void;
}

export interface ToolRuntimeLogger {
  warn(obj: unknown, msg?: string): void;
  error(obj: unknown, msg?: string): void;
}

export interface ToolRuntimeOptions {
  sources: readonly ToolSource[];
  hooks?: ToolRuntimeHooks;
  defaultTimeoutMs?: number;
  logger?: ToolRuntimeLogger;
}

/** Tools exposed for a single turn, with wire names resolved to descriptors. */
export interface TurnTools {
  descriptors: ToolDescriptor[];
  definitions: ToolDefinition[];
  approvalPredicate(call: { name: string }): boolean;
  descriptorFor(name: string): ToolDescriptor | undefined;
}
