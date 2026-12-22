import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('@mera/db', () => ({
  createAgent: vi.fn(),
  deleteAgentById: vi.fn(),
  findPublicAgentById: vi.fn(),
  listPublicAgents: vi.fn(),
  updateAgentById: vi.fn(),
}));

vi.mock('../../../integrations/agent-runtime/tools', () => ({
  createServerBuiltinSource: vi.fn(() => ({
    listTools: vi.fn(async () => [
      {
        originalName: 'calculator',
        displayName: 'Calculator',
        description: 'Evaluate math expressions.',
        permission: 'auto',
      },
    ]),
  })),
}));

vi.mock('../../connector', () => ({
  listConnectorCatalog: vi.fn(() => [{ id: 'google-workspace', title: 'Google Workspace' }]),
  listConnectorToolCatalog: vi.fn(),
}));

import {
  createAgent,
  deleteAgentById,
  findPublicAgentById,
  listPublicAgents,
  updateAgentById,
  type Database,
} from '@mera/db';
import {
  createAdminAgent,
  DEFAULT_PERSONAL_AGENT_NAME,
  deleteAdminAgent,
  listAdminAgents,
  listAdminAgentToolOptions,
  updateAdminAgent,
} from '../agents';
import { listConnectorToolCatalog } from '../../connector';

const db = {} as Database;

const AGENT = {
  id: 'agent-1',
  name: DEFAULT_PERSONAL_AGENT_NAME,
  description: 'Default description',
  instructions: 'Default instructions',
  provider: 'gemini',
  model: 'gemini-3.1-flash-lite-preview',
  modelParameters: {},
  tools: ['calculator'],
  visibility: 'public',
  accessLevel: 0,
  recursionLimit: null,
  memoryEnabled: null,
  authorId: 'admin-1',
  createdAt: '2026-12-22T00:00:00.000Z',
  updatedAt: '2026-12-22T00:00:00.000Z',
};

beforeEach(() => {
  vi.resetAllMocks();
  vi.mocked(listPublicAgents).mockResolvedValue([]);
  vi.mocked(createAgent).mockResolvedValue(AGENT as never);
  vi.mocked(findPublicAgentById).mockResolvedValue(AGENT as never);
  vi.mocked(updateAgentById).mockResolvedValue(AGENT as never);
  vi.mocked(deleteAgentById).mockResolvedValue(true);
  vi.mocked(listConnectorToolCatalog).mockResolvedValue([]);
});

describe('admin agents service', () => {
  it('seeds the Personal Agent when no shared agent exists', async () => {
    const agents = await listAdminAgents(db, 'admin-1');

    expect(createAgent).toHaveBeenCalledWith(
      db,
      'admin-1',
      expect.objectContaining({
        name: DEFAULT_PERSONAL_AGENT_NAME,
        visibility: 'public',
        tools: expect.arrayContaining(['calculator', 'current_time', 'search_tools']),
      }),
    );
    expect(agents).toHaveLength(1);
    expect(agents[0]).toMatchObject({ id: 'agent-1', name: DEFAULT_PERSONAL_AGENT_NAME });
  });

  it('does not reseed when shared agents already exist', async () => {
    vi.mocked(listPublicAgents).mockResolvedValue([AGENT] as never);

    const agents = await listAdminAgents(db, 'admin-1');

    expect(createAgent).not.toHaveBeenCalled();
    expect(agents).toHaveLength(1);
  });

  it('creates a shared agent with normalized tools', async () => {
    await createAdminAgent(db, 'admin-1', {
      name: '  Planner  ',
      description: ' Plans work ',
      instructions: 'Plan carefully.',
      tools: ['calculator', ' calculator ', 'search_tools'],
    });

    expect(createAgent).toHaveBeenCalledWith(db, 'admin-1', {
      name: 'Planner',
      description: 'Plans work',
      instructions: 'Plan carefully.',
      provider: expect.any(String),
      model: expect.any(String),
      tools: ['calculator', 'search_tools'],
      visibility: 'public',
    });
  });

  it('rejects a blank agent name', async () => {
    await expect(createAdminAgent(db, 'admin-1', { name: '   ' })).rejects.toThrow(
      'Agent name is required',
    );
    expect(createAgent).not.toHaveBeenCalled();
  });

  it('updates a shared agent using its owner', async () => {
    await updateAdminAgent(db, 'agent-1', {
      description: '  Updated  ',
      tools: ['connector:google-workspace:calendar_create_event'],
    });

    expect(updateAgentById).toHaveBeenCalledWith(db, 'agent-1', 'admin-1', {
      description: 'Updated',
      tools: ['connector:google-workspace:calendar_create_event'],
    });
  });

  it('returns 404 when updating or deleting a missing shared agent', async () => {
    vi.mocked(findPublicAgentById).mockResolvedValue(null);

    await expect(updateAdminAgent(db, 'missing', { name: 'X' })).rejects.toMatchObject({
      status: 404,
    });
    await expect(deleteAdminAgent(db, 'missing')).rejects.toMatchObject({ status: 404 });
    expect(deleteAgentById).not.toHaveBeenCalled();
  });

  it('deletes a shared agent using its owner', async () => {
    expect(await deleteAdminAgent(db, 'agent-1')).toBe(true);
    expect(deleteAgentById).toHaveBeenCalledWith(db, 'agent-1', 'admin-1');
  });

  it('lists builtin and connector tool options grouped by connector identifier', async () => {
    vi.mocked(listConnectorToolCatalog).mockResolvedValue([
      {
        identifier: 'google-workspace',
        toolName: 'calendar_create_event',
        displayName: 'Create calendar event',
        description: 'Create an event',
        category: 'write',
        permission: 'needs_approval',
      },
    ] as never);

    const catalog = await listAdminAgentToolOptions(db);

    expect(catalog.groups).toHaveLength(2);
    expect(catalog.groups[0]).toMatchObject({
      id: 'builtin',
      kind: 'builtin',
      tools: [
        {
          key: 'calculator',
          label: 'Calculator',
          description: 'Evaluate math expressions.',
        },
      ],
    });
    expect(catalog.groups[1]).toMatchObject({
      id: 'connector:google-workspace',
      label: 'Google Workspace',
      kind: 'connector',
      tools: [
        {
          key: 'connector:google-workspace:calendar_create_event',
          label: 'Create calendar event',
          permission: 'needs_approval',
        },
      ],
    });
  });
});
