import type {
  ToolDefinition,
  ToolExecuteContext,
  ToolExecuteResult,
} from '@mera/tools';
import type { ToolCall } from './message';
import type { ToolRunContext, ToolRunResult, ToolTransport } from './ports';

export { ToolRegistry, toLLMToolDefinitions } from '@mera/tools';
export type {
  ToolDefinition,
  ToolExecuteContext,
  ToolExecuteResult,
} from '@mera/tools';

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
  registry: import('@mera/tools').ToolRegistry,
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
        const executeContext: ToolExecuteContext = { call, context };
        const output = normalizeResult(
          await definition.execute(call.args ?? {}, executeContext),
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
