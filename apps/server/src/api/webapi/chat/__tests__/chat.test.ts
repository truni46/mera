import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../../../../services/chat/stream', () => ({ streamChat: vi.fn() }));
vi.mock('../../../../services/aiProvider', () => ({
  modelCatalog: vi.fn(async () => ({
    current: { model: 'gpt-4o-mini', provider: 'openai' },
    providers: [
      {
        label: 'OpenAI',
        models: [{ id: 'gpt-4o-mini', name: 'GPT-4o mini', type: 'chat' }],
        provider: 'openai',
      },
    ],
  })),
}));
vi.mock('../../../../auth', () => ({ auth: { api: { getSession: vi.fn() } } }));

import { buildApi } from '../../../app';
import * as chatStream from '../../../../services/chat/stream';
import * as aiProvider from '../../../../services/aiProvider';
import { mockSession } from '../../../../test/auth';

const app = buildApi();
const mockedChat = vi.mocked(chatStream);
const AUTH_HEADER = { authorization: 'Bearer test-session' };

beforeEach(() => {
  vi.resetAllMocks();
  mockSession();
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
    vi.mocked(aiProvider.modelCatalog).mockResolvedValue({
      current: { model: 'gpt-4o-mini', provider: 'openai' },
      providers: [
        {
          label: 'OpenAI',
          models: [{ id: 'gpt-4o-mini', name: 'GPT-4o mini', type: 'chat' }],
          provider: 'openai',
        },
      ],
    });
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

  it('accepts a chat model the catalog offers', async () => {
    vi.mocked(aiProvider.modelCatalog).mockResolvedValue({
      current: { model: 'gpt-4o-mini', provider: 'openai' },
      providers: [
        {
          label: 'OpenAI',
          models: [{ id: 'gpt-4o-mini', name: 'GPT-4o mini', type: 'chat' }],
          provider: 'openai',
        },
      ],
    });
    mockedChat.streamChat.mockImplementation(async function* () {
      yield { done: true, fullResponse: '', sources: [] };
    });

    const res = await app.request('/webapi/chat/completions', {
      method: 'POST',
      headers: { ...AUTH_HEADER, 'content-type': 'application/json' },
      body: JSON.stringify({
        message: 'hi',
        conversationId: 'conv-1',
        provider: 'openai',
        model: 'gpt-4o-mini',
      }),
    });

    expect(res.status).toBe(200);
    expect(chatStream.streamChat).toHaveBeenCalledWith(
      expect.anything(),
      'user-1',
      expect.objectContaining({ model: 'gpt-4o-mini', provider: 'openai' }),
    );
  });

  it('rejects a model the catalog does not offer', async () => {
    const res = await app.request('/webapi/chat/completions', {
      method: 'POST',
      headers: { ...AUTH_HEADER, 'content-type': 'application/json' },
      body: JSON.stringify({ message: 'hi', conversationId: 'conv-1', model: 'nope' }),
    });

    expect(res.status).toBe(422);
    expect(mockedChat.streamChat).not.toHaveBeenCalled();
  });

  it('rejects a non-chat model', async () => {
    vi.mocked(aiProvider.modelCatalog).mockResolvedValue({
      current: null,
      providers: [
        {
          label: 'OpenAI',
          models: [{ id: 'text-embedding-3-small', name: 'text-embedding-3-small', type: 'embedding' }],
          provider: 'openai',
        },
      ],
    });

    const res = await app.request('/webapi/chat/completions', {
      method: 'POST',
      headers: { ...AUTH_HEADER, 'content-type': 'application/json' },
      body: JSON.stringify({
        message: 'hi',
        conversationId: 'conv-1',
        provider: 'openai',
        model: 'text-embedding-3-small',
      }),
    });

    expect(res.status).toBe(422);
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
