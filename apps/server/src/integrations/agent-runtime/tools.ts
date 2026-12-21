import { createToolTransport, ToolRegistry } from '@mera/agent-runtime';
import type { ToolTransport } from '@mera/agent-runtime';
import { withToolSpan } from '@mera/observability';
import type { ToolSpanContext } from '@mera/observability';
import { calculatorTool } from '@mera/builtin-tools';
import { currentTimeTool } from '../../modules/agent-runtime/builtins';

/** Tools every agent can be granted; the runtime never includes concrete tools. */
export function createServerToolRegistry(): ToolRegistry {
  const registry = new ToolRegistry();
  registry.register(calculatorTool);
  registry.register(currentTimeTool);
  return registry;
}

export const defaultServerToolRegistry = createServerToolRegistry();

/**
 * Wraps each registered tool in a metadata-only OTel tool span, then exposes
 * the registry through the runtime's tool transport (unknown tools and thrown
 * errors become error results).
 */
export function createServerToolTransport(
  registry: ToolRegistry,
  telemetry: ToolSpanContext = {},
): ToolTransport {
  const wrapped = new ToolRegistry();
  for (const definition of registry.list()) {
    wrapped.register({
      ...definition,
      execute: (args) =>
        withToolSpan(definition.name, telemetry, async () => definition.execute(args)),
    });
  }
  return createToolTransport(wrapped);
}
