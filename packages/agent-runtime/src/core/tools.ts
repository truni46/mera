import type { LLMToolDefinition } from './llm';
import type { ToolCall } from './message';
import type { ToolRunContext, ToolRunResult, ToolTransport } from './ports';

/**
 * A tool may return a plain string or a full result (including
 * `status: 'pending'` for async tools).
 */
export type ToolExecuteResult = string | ToolRunResult;

/** Runtime metadata passed to a tool alongside its model-supplied arguments. */
export interface ToolExecuteContext {
  call: ToolCall;
  context: ToolRunContext;
}

/**
 * A tool an agent can call. `parameters` is a JSON Schema object, the same
 * shape a provider expects on the wire. A subagent is registered as a regular
 * tool, so spawning one goes through the normal tool-call task.
 */
export interface ToolDefinition extends LLMToolDefinition {
  execute: (
    args: Record<string, unknown>,
    context?: ToolExecuteContext,
  ) => Promise<ToolExecuteResult> | ToolExecuteResult;
}

/**
 * The tools an agent can reach. A registry is the single place a name is
 * resolved, so a run never executes something the agent was not granted.
 */
export class ToolRegistry {
  private readonly tools = new Map<string, ToolDefinition>();

  register(definition: ToolDefinition): void {
    if (this.tools.has(definition.name)) {
      throw new Error(`Tool already registered: ${definition.name}`);
    }
    this.tools.set(definition.name, definition);
  }

  has(name: string): boolean {
    return this.tools.has(name);
  }

  get(name: string): ToolDefinition | undefined {
    return this.tools.get(name);
  }

  list(): ToolDefinition[] {
    return [...this.tools.values()];
  }

  /** Resolves the granted names, ignoring names the registry does not know. */
  resolve(names: readonly string[]): ToolDefinition[] {
    const resolved: ToolDefinition[] = [];
    for (const name of names) {
      const definition = this.tools.get(name);
      if (definition !== undefined) resolved.push(definition);
    }
    return resolved;
  }
}

export function toLLMToolDefinitions(definitions: readonly ToolDefinition[]): LLMToolDefinition[] {
  return definitions.map((definition) => ({
    name: definition.name,
    description: definition.description,
    parameters: definition.parameters,
  }));
}

export interface ToolTransportHooks {
  beforeToolCall?(input: {
    call: ToolCall;
    definition: ToolDefinition;
    context: ToolRunContext;
  }): Promise<void> | void;
  afterToolCall?(input: {
    call: ToolCall;
    context: ToolRunContext;
    definition?: ToolDefinition;
    error?: unknown;
    result: ToolRunResult;
  }): Promise<void> | void;
}

function normalizeResult(result: ToolExecuteResult): ToolRunResult {
  if (typeof result === 'string') return { output: result, error: false };
  return result;
}

/**
 * Wraps a `ToolRegistry` into the runtime tool port. Unknown tools and thrown
 * errors become error tool results so the model can recover instead of the
 * turn aborting. Unknown tools are marked non-retryable.
 */
export function createToolTransport(
  registry: ToolRegistry,
  hooks: ToolTransportHooks = {},
): ToolTransport {
  return {
    async run(call: ToolCall, context: ToolRunContext): Promise<ToolRunResult> {
      const definition = registry.get(call.name);
      if (definition === undefined) {
        const result: ToolRunResult = {
          output: `Error: unknown tool "${call.name}".`,
          error: true,
          retryable: false,
        };
        await hooks.afterToolCall?.({ call, context, result });
        return result;
      }

      try {
        await hooks.beforeToolCall?.({ call, definition, context });
        const output = normalizeResult(
          await definition.execute(call.args ?? {}, { call, context }),
        );
        const result: ToolRunResult =
          output.status === 'pending' ? output : { ...output, status: 'completed' };
        await hooks.afterToolCall?.({ call, context, definition, result });
        return result;
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        const result: ToolRunResult = { output: `Error: ${message}`, error: true };
        await hooks.afterToolCall?.({ call, context, definition, error, result });
        return result;
      }
    },
  };
}
