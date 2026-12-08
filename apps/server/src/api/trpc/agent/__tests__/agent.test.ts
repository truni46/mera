import { beforeEach, describe, expect, it, vi } from 'vitest';
import superjson from 'superjson';

vi.mock('../../../../services/agent', () => ({
  createAgent: vi.fn(),
  deleteAgent: vi.fn(),
  getAgent: vi.fn(),
  listAgents: vi.fn(),
  updateAgent: vi.fn(),
}));

vi.mock('../../../../auth', () => ({ auth: { api: { getSession: vi.fn() } } }));

import { buildApi } from '../../../app';
import * as agentService from '../../../../services/agent';
import { mockSession } from '../../../../test/auth';

const app = buildApi();
const mocked = vi.mocked(agentService);
const AUTH_HEADER = { authorization: 'Bearer test-session' };
const JSON_HEADER = { ...AUTH_HEADER, 'content-type': 'application/json' };

function get(path: string, input: unknown) {
  return app.request(`${path}?input=${encodeURIComponent(superjson.stringify(input))}`, {
    headers: AUTH_HEADER,
  });
}

function post(path: string, input: unknown) {
  return app.request(path, {
    method: 'POST',
    headers: JSON_HEADER,
    body: superjson.stringify(input),
  });
}

const AGENT = { id: 'agent-1', name: 'Researcher' };

beforeEach(() => {
  vi.resetAllMocks();
  mockSession();
});

describe('agent.list', () => {
  it('requires authentication', async () => {
    const res = await app.request('/trpc/agent.list');

    expect(res.status).toBe(401);
  });

  it('returns the service result', async () => {
    mocked.listAgents.mockResolvedValue([AGENT] as never);

    const res = await app.request('/trpc/agent.list', { headers: AUTH_HEADER });

    expect(res.status).toBe(200);
    const body = (await res.json()) as { result: { data: { json: unknown[] } } };
    expect(body.result.data.json).toHaveLength(1);
  });
});

describe('agent.get', () => {
  it('maps a missing agent to NOT_FOUND', async () => {
    mocked.getAgent.mockResolvedValue(null);

    const res = await get('/trpc/agent.get', { agentId: 'agent-1' });

    expect(res.status).toBe(404);
  });
});

describe('agent.create', () => {
  it('passes the payload to the service', async () => {
    mocked.createAgent.mockResolvedValue(AGENT as never);

    const res = await post('/trpc/agent.create', {
      name: 'Researcher',
      provider: 'gemini',
      model: 'gemini-3.1-flash-lite-preview',
    });

    expect(res.status).toBe(200);
    expect(mocked.createAgent).toHaveBeenCalledWith(expect.anything(), 'user-1', {
      name: 'Researcher',
      provider: 'gemini',
      model: 'gemini-3.1-flash-lite-preview',
    });
  });
});

describe('agent.update', () => {
  it('maps a missing agent to NOT_FOUND', async () => {
    mocked.updateAgent.mockResolvedValue(null);

    const res = await post('/trpc/agent.update', { agentId: 'agent-1', name: 'Renamed' });

    expect(res.status).toBe(404);
  });

  it('splits the id from the fields', async () => {
    mocked.updateAgent.mockResolvedValue(AGENT as never);

    const res = await post('/trpc/agent.update', { agentId: 'agent-1', name: 'Renamed' });

    expect(res.status).toBe(200);
    expect(mocked.updateAgent).toHaveBeenCalledWith(expect.anything(), 'agent-1', 'user-1', {
      name: 'Renamed',
    });
  });
});

describe('agent.delete', () => {
  it('maps a missing agent to NOT_FOUND', async () => {
    mocked.deleteAgent.mockResolvedValue(false);

    const res = await post('/trpc/agent.delete', { agentId: 'agent-1' });

    expect(res.status).toBe(404);
  });

  it('reports success', async () => {
    mocked.deleteAgent.mockResolvedValue(true);

    const res = await post('/trpc/agent.delete', { agentId: 'agent-1' });

    expect(res.status).toBe(200);
    const body = (await res.json()) as { result: { data: { json: { success: boolean } } } };
    expect(body.result.data.json).toEqual({ success: true });
  });
});
