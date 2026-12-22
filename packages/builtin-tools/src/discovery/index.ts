import { ToolSourceError } from '@mera/tools';
import type { ToolDefinition, ToolDescriptor } from '@mera/tools';

export interface DiscoveryController {
  listCatalog(): Promise<ToolDescriptor[]> | ToolDescriptor[];
  activate(names: string[]): Promise<void> | void;
}

function requireString(args: Record<string, unknown>, key: string): string {
  const value = args[key];
  if (typeof value !== 'string') {
    throw new ToolSourceError('validation', `"${key}" is required and must be a string.`);
  }
  return value;
}

function optionalLimit(args: Record<string, unknown>): number {
  const value = args.limit;
  if (value === undefined) return 20;
  if (typeof value !== 'number' || !Number.isFinite(value) || value < 1) {
    throw new ToolSourceError('validation', '"limit" must be a positive number.');
  }
  return Math.floor(value);
}

function formatCompactDescriptor(descriptor: ToolDescriptor): string {
  const displayName =
    descriptor.displayName !== undefined && descriptor.displayName !== descriptor.name
      ? ` (${descriptor.displayName})`
      : '';
  return `${descriptor.name}${displayName} [${descriptor.source}] (${descriptor.permission}): ${descriptor.description}`;
}

/** Progressive-disclosure tools: search the catalog, inspect one tool and activate tools. */
export function createDiscoveryTools(controller: DiscoveryController): ToolDefinition[] {
  const searchTools: ToolDefinition = {
    name: 'search_tools',
    description:
      'Search available tools by name, display name, description or source. Returns compact matching entries with name, source and permission.',
    parameters: {
      type: 'object',
      properties: {
        query: {
          type: 'string',
          description: 'Case-insensitive search query. An empty query lists all tools.',
        },
        limit: {
          type: 'integer',
          minimum: 1,
          description: 'Maximum number of results to return. Defaults to 20.',
        },
      },
      required: ['query'],
      additionalProperties: false,
    },
    execute: async (args) => {
      const query = requireString(args, 'query');
      const limit = optionalLimit(args);
      const catalog = await controller.listCatalog();
      const needle = query.trim().toLowerCase();

      const matches = catalog.filter((descriptor) => {
        if (needle === '') return true;
        const haystack = [
          descriptor.name,
          descriptor.displayName ?? '',
          descriptor.description,
          descriptor.source,
          descriptor.sourceId,
        ];
        return haystack.some((value) => value.toLowerCase().includes(needle));
      });

      if (matches.length === 0) return 'No tools found.';
      const limited = matches.slice(0, limit);
      const lines = limited.map(formatCompactDescriptor);
      if (matches.length > limited.length) {
        lines.push(`...and ${matches.length - limited.length} more.`);
      }
      return lines.join('\n');
    },
  };

  const getToolDetails: ToolDefinition = {
    name: 'get_tool_details',
    description:
      'Return the full descriptor (including the parameter JSON schema) for one tool from the catalog.',
    parameters: {
      type: 'object',
      properties: {
        name: {
          type: 'string',
          description: 'Exact tool name from the catalog.',
        },
      },
      required: ['name'],
      additionalProperties: false,
    },
    execute: async (args) => {
      const name = requireString(args, 'name').trim();
      const catalog = await controller.listCatalog();
      const descriptor = catalog.find((item) => item.name === name);
      if (descriptor === undefined) {
        return `Tool not found: ${name}`;
      }
      return JSON.stringify(descriptor, null, 2);
    },
  };

  const activateTools: ToolDefinition = {
    name: 'activate_tools',
    description: 'Activate one or more catalog tools for the current conversation.',
    parameters: {
      type: 'object',
      properties: {
        names: {
          type: 'array',
          items: { type: 'string' },
          minItems: 1,
          description: 'Tool names from the catalog to activate.',
        },
      },
      required: ['names'],
      additionalProperties: false,
    },
    execute: async (args) => {
      const rawNames = args.names;
      if (!Array.isArray(rawNames) || rawNames.length === 0) {
        throw new ToolSourceError('validation', '"names" must be a non-empty array of strings.');
      }
      const names: string[] = [];
      for (const raw of rawNames) {
        if (typeof raw !== 'string' || raw.trim() === '') {
          throw new ToolSourceError('validation', '"names" must contain non-empty strings.');
        }
        const name = raw.trim();
        if (!names.includes(name)) names.push(name);
      }

      const catalog = await controller.listCatalog();
      const knownNames = new Set(catalog.map((descriptor) => descriptor.name));
      const unknown = names.filter((name) => !knownNames.has(name));
      if (unknown.length > 0) {
        throw new ToolSourceError('validation', `Unknown tool(s): ${unknown.join(', ')}`);
      }

      await controller.activate(names);
      return `Activated tools: ${names.join(', ')}`;
    },
  };

  return [searchTools, getToolDetails, activateTools];
}
