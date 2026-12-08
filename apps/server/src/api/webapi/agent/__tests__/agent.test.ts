import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../../../../services/agent', () => ({
  runTurn: vi.fn(),
  streamTurn: vi.fn(),
}));

vi.mock('../../../../auth', () => ({ auth: { api: { getSession: vi.fn() } } }));

import { buildApi } from '../../../app';
import * as agentService from '../../../../services/agent';
import { mockSession } from '../../../../test/auth';

const app = buildApi();
const mocked = vi.mocked(agentService);
const AUTH_HEADER = { authorization: 'Bearer test-session' };
const JSON_HEADER = { ...AUTH_HEADER, 'content-type': 'application/json' };

function post(path: string, body: unknown, headers: Record<string, string> = JSON_HEADER) {
  return app.request(path, { method: 'POST', headers, body: JSON.stringify(body) });
}

beforeEach(() => {
  vi.resetAllMocks();
  mockSession();
});

describe('POST /webapi/agents/:id/run', () => {
  it('requires authentication', async () => {
    const res = await post(
      '/webapi/agents/agent-1/run',
      { input: 'hi' },
      { 'content-type': 'application/json' },
    );

    expect(res.status).toBe(401);
  });

  it('rejects a body without an input', async () => {
    const res = await post('/webapi/agents/agent-1/run', {});

    expect(res.status).toBe(422);
    expect(mocked.runTurn).not.toHaveBeenCalled();
  });

  it('returns the run result', async () => {
    mocked.runTurn.mockResolvedValue({ content: 'Answer', steps: 1, sources: [] });

    const res = await post('/webapi/agents/agent-1/run', { input: 'hi' });

    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ content: 'Answer', steps: 1, sources: [] });
    expect(mocked.runTurn).toHaveBeenCalledWith(expect.anything(), 'agent-1', 'user-1', {
      input: 'hi',
      history: undefined,
      documentIds: undefined,
    });
  });
});

describe('POST /webapi/agents/:id/stream', () => {
  it('streams the turn as text/event-stream', async () => {
    mocked.streamTurn.mockImplementation(async function* () {
      yield { type: 'text', text: 'Hel' };
      yield { type: 'text', text: 'lo' };
      yield { type: 'done', content: 'Hello', steps: 1, toolCalls: [] };
    });

    const res = await post('/webapi/agents/agent-1/stream', { input: 'hi' });

    expect(res.status).toBe(200);
    expect(res.headers.get('content-type')).toContain('text/event-stream');
    const text = await res.text();
    expect(text).toContain('data: {"chunk":"Hel"}');
    expect(text).toContain('"done":true');
  });

  it('reports a failure as an error event rather than a broken stream', async () => {
    mocked.streamTurn.mockImplementation(async function* () {
      throw new Error('model unavailable');
    });

    const res = await post('/webapi/agents/agent-1/stream', { input: 'hi' });

    expect(res.status).toBe(200);
    expect(await res.text()).toContain('"error":"model unavailable"');
  });
});
