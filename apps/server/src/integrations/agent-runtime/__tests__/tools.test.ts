import { describe, expect, it, vi } from 'vitest';

vi.mock('@mera/db', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@mera/db')>();
  return {
    ...actual,
    listConnectorsByUser: vi.fn(async () => []),
  };
});

import type { Database } from '@mera/db';
import type { ToolExecuteContext } from '@mera/tools';
import { resolveTurnTools } from '../tools';

const db = {} as Database;

describe('resolveTurnTools', () => {
  it('exposes only granted builtin tools when discovery is not enabled', async () => {
    const resolved = await resolveTurnTools(db, 'user-1', ['calculator']);
    expect(resolved.definitions.map((definition) => definition.name)).toEqual(['calculator']);
    expect(resolved.discoverableDefinitions).toEqual([]);
    expect(resolved.descriptors.map((descriptor) => descriptor.name)).toEqual(['calculator']);
  });

  it('switches to discovery mode when search_tools is granted', async () => {
    const resolved = await resolveTurnTools(db, 'user-1', ['calculator', 'search_tools']);
    const active = resolved.definitions.map((definition) => definition.name);
    expect(active).toEqual(
      expect.arrayContaining(['calculator', 'search_tools', 'get_tool_details', 'activate_tools']),
    );
    const discoverable = resolved.discoverableDefinitions.map((definition) => definition.name);
    expect(discoverable).toContain('current_time');
    expect(discoverable).not.toContain('calculator');
    expect(discoverable).not.toContain('search_tools');
  });

  it('activate_tools records names on the live agent state', async () => {
    const resolved = await resolveTurnTools(db, 'user-1', ['search_tools']);
    const activate = resolved.definitions.find((definition) => definition.name === 'activate_tools');
    expect(activate).toBeDefined();
    const state: { activatedTools?: string[]; status?: string; messages?: unknown[] } = {
      activatedTools: ['existing'],
    };
    const result = await activate?.execute(
      { names: ['current_time'] },
      {
        call: { id: 'call-1', name: 'activate_tools', args: { names: ['current_time'] } },
        context: { state },
      } as unknown as ToolExecuteContext,
    );
    expect(result).toMatchObject({ error: false });
    expect(state.activatedTools).toEqual(['existing', 'current_time']);
  });

  it('activate_tools rejects unknown tool names without touching state', async () => {
    const resolved = await resolveTurnTools(db, 'user-1', ['search_tools']);
    const activate = resolved.definitions.find((definition) => definition.name === 'activate_tools');
    const state: { activatedTools?: string[] } = {};
    const result = await activate?.execute(
      { names: ['nope'] },
      {
        call: { id: 'call-1', name: 'activate_tools', args: { names: ['nope'] } },
        context: { state },
      } as unknown as ToolExecuteContext,
    );
    expect(result).toMatchObject({ error: true });
    expect(state.activatedTools).toBeUndefined();
  });
});
