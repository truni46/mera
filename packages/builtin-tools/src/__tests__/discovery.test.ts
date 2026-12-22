import { describe, expect, it, vi } from 'vitest';
import { ToolSourceError } from '@mera/tools';
import type { ToolDescriptor } from '@mera/tools';
import { createDiscoveryTools } from '../index';
import type { DiscoveryController, ToolDefinition } from '../index';

const catalog: ToolDescriptor[] = [
  {
    name: 'calculator',
    displayName: 'Calculator',
    description: 'Evaluate math expressions.',
    parameters: {
      type: 'object',
      properties: { input: { type: 'string' } },
      required: ['input'],
    },
    source: 'builtin',
    sourceId: 'builtin',
    originalName: 'calculator',
    permission: 'auto',
  },
  {
    name: 'google-workspace____calendar_create_event',
    displayName: 'Create calendar event',
    description: 'Create an event on Google Calendar.',
    parameters: {
      type: 'object',
      properties: { title: { type: 'string' } },
      required: ['title'],
    },
    source: 'connector',
    sourceId: 'google-workspace',
    originalName: 'calendar_create_event',
    permission: 'needs_approval',
  },
];

function toolsByName(definitions: ToolDefinition[]): Map<string, ToolDefinition> {
  return new Map(definitions.map((definition) => [definition.name, definition]));
}

async function call(
  tools: Map<string, ToolDefinition>,
  name: string,
  args: Record<string, unknown>,
): Promise<string> {
  const tool = tools.get(name);
  if (tool === undefined) throw new Error(`Missing tool: ${name}`);
  const result = await tool.execute(args);
  return typeof result === 'string' ? result : result.output;
}

function createController(): {
  controller: DiscoveryController;
  activate: ReturnType<typeof vi.fn>;
} {
  const activate = vi.fn(async () => {});
  return {
    controller: {
      listCatalog: () => catalog,
      activate,
    },
    activate,
  };
}

describe('discovery tools', () => {
  it('exposes proper JSON schemas', () => {
    const { controller } = createController();
    const tools = toolsByName(createDiscoveryTools(controller));
    const search = tools.get('search_tools');
    const details = tools.get('get_tool_details');
    const activate = tools.get('activate_tools');

    expect(search?.parameters).toMatchObject({
      type: 'object',
      required: ['query'],
    });
    expect(details?.parameters).toMatchObject({
      type: 'object',
      required: ['name'],
    });
    expect(activate?.parameters).toMatchObject({
      type: 'object',
      required: ['names'],
    });
  });

  it('searches the catalog case-insensitively and honors limit', async () => {
    const { controller } = createController();
    const tools = toolsByName(createDiscoveryTools(controller));

    const all = await call(tools, 'search_tools', { query: '' });
    expect(all).toContain('calculator');
    expect(all).toContain('google-workspace____calendar_create_event');

    const byDescription = await call(tools, 'search_tools', { query: 'MATH' });
    expect(byDescription).toContain('calculator');
    expect(byDescription).toContain('[builtin]');
    expect(byDescription).toContain('(auto)');
    expect(byDescription).not.toContain('create_event');

    const bySource = await call(tools, 'search_tools', { query: 'connector' });
    expect(bySource).toContain('needs_approval');

    const byDisplayName = await call(tools, 'search_tools', { query: 'calendar event' });
    expect(byDisplayName).toContain('calendar_create_event');

    const limited = await call(tools, 'search_tools', { query: '', limit: 1 });
    expect(limited).toContain('calculator');
    expect(limited).toContain('...and 1 more.');
  });

  it('returns full descriptor JSON from the catalog or an error message', async () => {
    const { controller } = createController();
    const tools = toolsByName(createDiscoveryTools(controller));

    const details = await call(tools, 'get_tool_details', { name: 'calculator' });
    expect(JSON.parse(details)).toEqual(catalog[0]);

    const missing = await call(tools, 'get_tool_details', { name: 'nope' });
    expect(missing).toBe('Tool not found: nope');
  });

  it('activates known tools and rejects unknown names', async () => {
    const { controller, activate } = createController();
    const tools = toolsByName(createDiscoveryTools(controller));

    const confirmed = await call(tools, 'activate_tools', { names: ['calculator'] });
    expect(activate).toHaveBeenCalledWith(['calculator']);
    expect(confirmed).toContain('calculator');

    activate.mockClear();
    await expect(
      call(tools, 'activate_tools', {
        names: ['calculator', 'missing_tool'],
      }),
    ).rejects.toBeInstanceOf(ToolSourceError);
    expect(activate).not.toHaveBeenCalled();

    await expect(call(tools, 'activate_tools', { names: [] })).rejects.toMatchObject({
      code: 'validation',
    });
  });
});
