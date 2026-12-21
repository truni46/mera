import type { ToolDefinition } from './tools';
import { ToolRegistry } from './tools';
import { calculatorTool as builtinCalculatorTool } from '@mera/builtin-tools';

/** The package tool adapted to the legacy LangGraph module's Promise-only shape. */
export const calculatorTool: ToolDefinition = {
  name: builtinCalculatorTool.name,
  description: builtinCalculatorTool.description,
  parameters: builtinCalculatorTool.parameters,
  execute: async (args) => String(await builtinCalculatorTool.execute(args)),
};

export const currentTimeTool: ToolDefinition = {
  name: 'current_time',
  description: 'Get the current date and time in UTC as an ISO 8601 timestamp.',
  parameters: { type: 'object', properties: {}, additionalProperties: false },
  execute: async () => new Date().toISOString(),
};

/** The tools every agent can be granted. */
export function createToolRegistry(): ToolRegistry {
  const registry = new ToolRegistry();
  registry.register(calculatorTool);
  registry.register(currentTimeTool);
  return registry;
}

export const defaultToolRegistry = createToolRegistry();
