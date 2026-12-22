import { ToolSourceError } from '@mera/tools';
import type {
  ToolDefinition,
  ToolDescriptor,
  ToolPermission,
  ToolSource,
  ToolSourceContext,
} from '@mera/tools';

export interface BuiltinToolSourceOptions {
  id?: string;
  permissions?: Record<string, ToolPermission>;
  descriptors?: Record<string, Partial<ToolDescriptor>>;
}

/**
 * Wraps concrete ToolDefinitions as a builtin ToolSource. Builtin wire names
 * are the plain tool names (no source prefix), and every tool defaults to
 * permission "auto" unless overridden.
 */
export function createBuiltinToolSource(
  definitions: ToolDefinition[],
  options: BuiltinToolSourceOptions = {},
): ToolSource {
  const sourceId = options.id ?? 'builtin';
  const definitionsByName = new Map<string, ToolDefinition>();
  for (const definition of definitions) {
    definitionsByName.set(definition.name, definition);
  }

  const buildDescriptor = (definition: ToolDefinition): ToolDescriptor => {
    const base: ToolDescriptor = {
      name: definition.name,
      description: definition.description,
      parameters: definition.parameters,
      source: 'builtin',
      sourceId,
      originalName: definition.name,
      permission: options.permissions?.[definition.name] ?? 'auto',
    };
    const override = options.descriptors?.[definition.name];
    return override === undefined ? base : { ...base, ...override };
  };

  return {
    kind: 'builtin',
    id: sourceId,
    async listTools(_ctx: ToolSourceContext): Promise<ToolDescriptor[]> {
      return definitions.map(buildDescriptor);
    },
    async execute(descriptor, args) {
      const definition =
        definitionsByName.get(descriptor.originalName) ?? definitionsByName.get(descriptor.name);
      if (definition === undefined) {
        throw new ToolSourceError('not_found', `Unknown builtin tool: ${descriptor.name}`);
      }
      return definition.execute(args);
    },
  };
}
