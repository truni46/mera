import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../../../../services/chat/stream', () => ({ streamChat: vi.fn() }));
vi.mock('../../../../services/aiProvider', () => ({ credentialProviders: vi.fn(async () => []) }));
vi.mock('../../../../auth', () => ({ auth: { api: { getSession: vi.fn() } } }));

import { buildApi } from '../../../app';
import * as chatStream from '../../../../services/chat/stream';
import { mockSession } from '../../../../test/auth';

const app = buildApi();
const mockedChat = vi.mocked(chatStream);
const AUTH_HEADER = { authorization: 'Bearer test-session' };

beforeEach(() => {
  vi.resetAllMocks();
  mockSession();
});

describe('GET /webapi/chat/models', () => {
  it('requires authentication', async () => {
    const res = await app.request('/webapi/chat/models');

    expect(res.status).toBe(401);
  });

  it('returns the selectable models and the deployment default', async () => {
    const res = await app.request('/webapi/chat/models', { headers: AUTH_HEADER });

    expect(res.status).toBe(200);
    const body = (await res.json()) as {
      current: { model: string; provider: string };
      models: { label: string; model: string; provider: string }[];
    };
    expect(body.models.length).toBeGreaterThan(0);
    expect(body.current.provider).toBeTypeOf('string');
    expect(body.models[0]).toMatchObject({ label: expect.any(String) });
  });
});

describe('POST /webapi/chat/completions', () => {
  it('requires authentication', async () => {
    const res = await app.request('/webapi/chat/completions', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ message: 'hi', conversationId: 'conv-1' }),
    });

    expect(res.status).toBe(401);
  });

  it('rejects a body without a message', async () => {
    const res = await app.request('/webapi/chat/completions', {
      method: 'POST',
      headers: { ...AUTH_HEADER, 'content-type': 'application/json' },
      body: JSON.stringify({ conversationId: 'conv-1' }),
    });

    expect(res.status).toBe(422);
    expect(mockedChat.streamChat).not.toHaveBeenCalled();
  });

  it('streams the turn as text/event-stream', async () => {
    mockedChat.streamChat.mockImplementation(async function* () {
      yield { chunk: 'Hel' };
      yield { chunk: 'lo' };
      yield { done: true, fullResponse: 'Hello', sources: [] };
    });

    const res = await app.request('/webapi/chat/completions', {
      method: 'POST',
      headers: { ...AUTH_HEADER, 'content-type': 'application/json' },
      body: JSON.stringify({ message: 'hi', conversationId: 'conv-1' }),
    });

    expect(res.status).toBe(200);
    expect(res.headers.get('content-type')).toContain('text/event-stream');
    const text = await res.text();
    expect(text).toContain('data: {"chunk":"Hel"}');
    expect(text).toContain('"done":true');
    expect(mockedChat.streamChat).toHaveBeenCalledWith(expect.anything(), 'user-1', {
      input: 'hi',
      conversationId: 'conv-1',
      documentIds: undefined,
    });
  });

  it('rejects a model the deployment does not offer', async () => {
    const res = await app.request('/webapi/chat/completions', {
      method: 'POST',
      headers: { ...AUTH_HEADER, 'content-type': 'application/json' },
      body: JSON.stringify({ message: 'hi', conversationId: 'conv-1', model: 'nope' }),
    });

    expect(res.status).toBe(422);
    expect(mockedChat.streamChat).not.toHaveBeenCalled();
  });

  it('reports a failure as an error event rather than a broken stream', async () => {
    mockedChat.streamChat.mockImplementation(async function* () {
      throw new Error('model unavailable');
    });

    const res = await app.request('/webapi/chat/completions', {
      method: 'POST',
      headers: { ...AUTH_HEADER, 'content-type': 'application/json' },
      body: JSON.stringify({ message: 'hi', conversationId: 'conv-1' }),
    });

    expect(res.status).toBe(200);
    expect(await res.text()).toContain('"error":"model unavailable"');
  });
});
