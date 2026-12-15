import { ToolMessage } from '@langchain/core/messages';
import type { ToolCall } from '@langchain/core/messages/tool';
import { withToolSpan, type ToolSpanContext } from '@mera/observability';

/**
 * A tool an agent can call. `parameters` is a JSON Schema object, the same
 * shape a provider expects on the wire, so it doubles as the binding
 * definition and as documentation for the host.
 */
export interface ToolDefinition {
  name: string;
  description: string;
  parameters: Record<string, unknown>;
  execute: (args: Record<string, unknown>) => Promise<string>;
}

/** The OpenAI-compatible function definition a model is bound with. */
export interface OpenAITool {
  type: 'function';
  function: {
    name: string;
    description: string;
    parameters: Record<string, unknown>;
  };
}

export function toOpenAITools(definitions: ToolDefinition[]): OpenAITool[] {
  return definitions.map((definition) => ({
    type: 'function' as const,
    function: {
      name: definition.name,
      description: definition.description,
      parameters: definition.parameters,
    },
  }));
}

/**
 * The tools an agent can reach. A registry is the single place a name is
 * resolved, so a run never executes something the agent was not granted, and
 * an unknown name fails closed with a tool error rather than a crash.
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
  resolve(names: string[]): ToolDefinition[] {
    const resolved: ToolDefinition[] = [];
    for (const name of names) {
      const definition = this.tools.get(name);
      if (definition !== undefined) resolved.push(definition);
    }
    return resolved;
  }
}

function contentToString(content: ToolMessage['content']): string {
  if (typeof content === 'string') return content;
  return JSON.stringify(content);
}

function callId(call: ToolCall, index: number): string {
  return call.id ?? `call_${index}`;
}

export { callId as toolCallId };

/**
 * Executes a batch of model-requested tool calls and returns the tool messages
 * to append to the conversation. A failed or unknown tool becomes an error
 * tool message so the model can recover instead of the run aborting.
 */
export async function executeToolCalls(
  calls: ToolCall[],
  registry: ToolRegistry,
  telemetry?: ToolSpanContext,
): Promise<ToolMessage[]> {
  return Promise.all(
    calls.map(async (call, index) => {
      const id = callId(call, index);
      const definition = registry.get(call.name);

      try {
        const output = await withToolSpan(call.name, telemetry, async () => {
          if (definition === undefined) throw new Error(`unknown tool "${call.name}".`);
          return definition.execute(call.args ?? {});
        });
        return new ToolMessage({ content: output, tool_call_id: id, name: call.name });
      } catch (error) {
        return new ToolMessage({
          content: `Error: ${(error as Error).message}`,
          tool_call_id: id,
          name: call.name,
          status: 'error',
        });
      }
    }),
  );
}

export { contentToString };
