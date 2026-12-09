import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../../../../services/memory', () => ({
  streamMemoryAgent: vi.fn(),
}));

vi.mock('../../../../auth', () => ({ auth: { api: { getSession: vi.fn() } } }));

import { buildApi } from '../../../app';
import * as memoryService from '../../../../services/memory';
import { mockSession } from '../../../../test/auth';

const app = buildApi();
const mocked = vi.mocked(memoryService);
const AUTH_HEADER = { authorization: 'Bearer test-session' };
const JSON_HEADER = { ...AUTH_HEADER, 'content-type': 'application/json' };

function post(path: string, body: unknown, headers: Record<string, string> = JSON_HEADER) {
  return app.request(path, { method: 'POST', headers, body: JSON.stringify(body) });
}

beforeEach(() => {
  vi.resetAllMocks();
  mockSession();
});

describe('POST /webapi/memory/chat', () => {
  it('requires authentication', async () => {
    const res = await post('/webapi/memory/chat', { input: 'hi' }, { 'content-type': 'application/json' });

    expect(res.status).toBe(401);
  });

  it('rejects a body without an input', async () => {
    const res = await post('/webapi/memory/chat', {});

    expect(res.status).toBe(422);
    expect(mocked.streamMemoryAgent).not.toHaveBeenCalled();
  });

  it('streams the turn as text/event-stream', async () => {
    mocked.streamMemoryAgent.mockImplementation(async function* () {
      yield { type: 'text', text: 'You like tea' };
      yield { type: 'done', content: 'You like tea', steps: 1, toolCalls: [] };
    });

    const res = await post('/webapi/memory/chat', { input: 'what do you know?' });

    expect(res.status).toBe(200);
    expect(res.headers.get('content-type')).toContain('text/event-stream');
    const text = await res.text();
    expect(text).toContain('data: {"chunk":"You like tea"}');
    expect(text).toContain('"done":true');
  });

  it('reports a failure as an error event', async () => {
    mocked.streamMemoryAgent.mockImplementation(async function* () {
      throw new Error('model unavailable');
    });

    const res = await post('/webapi/memory/chat', { input: 'hi' });

    expect(res.status).toBe(200);
    expect(await res.text()).toContain('"error":"model unavailable"');
  });
});
