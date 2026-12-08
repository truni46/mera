import { beforeEach, describe, expect, it, vi } from 'vitest';
import superjson from 'superjson';

vi.mock('../../../../services/chat', () => ({
  listConversations: vi.fn(),
  getConversation: vi.fn(),
  createConversation: vi.fn(),
  updateConversation: vi.fn(),
  deleteConversation: vi.fn(),
  getHistory: vi.fn(),
}));

vi.mock('../../../../auth', () => ({ auth: { api: { getSession: vi.fn() } } }));

import { buildApi } from '../../../app';
import * as chatService from '../../../../services/chat';
import { mockSession } from '../../../../test/auth';

const app = buildApi();
const mocked = vi.mocked(chatService);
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

beforeEach(() => {
  vi.resetAllMocks();
  mockSession();
});

describe('chat.listConversations', () => {
  it('requires authentication', async () => {
    const res = await app.request('/trpc/chat.listConversations');

    expect(res.status).toBe(401);
  });

  it('returns the service result', async () => {
    mocked.listConversations.mockResolvedValue([{ id: 'conv-1', title: 'Hi' } as never]);

    const res = await app.request('/trpc/chat.listConversations', { headers: AUTH_HEADER });

    expect(res.status).toBe(200);
    const body = (await res.json()) as { result: { data: { json: unknown } } };
    expect(body.result.data.json).toEqual([{ id: 'conv-1', title: 'Hi' }]);
  });
});

describe('chat.getConversation', () => {
  it('maps a missing conversation to NOT_FOUND', async () => {
    mocked.getConversation.mockResolvedValue(null);

    const res = await get('/trpc/chat.getConversation', { conversationId: 'conv-1' });

    expect(res.status).toBe(404);
    expect(mocked.getConversation).toHaveBeenCalledWith(expect.anything(), 'conv-1', 'user-1');
  });

  it('returns the conversation', async () => {
    mocked.getConversation.mockResolvedValue({ id: 'conv-1', title: 'Hi' } as never);

    const res = await get('/trpc/chat.getConversation', { conversationId: 'conv-1' });

    expect(res.status).toBe(200);
    const body = (await res.json()) as { result: { data: { json: { id: string } } } };
    expect(body.result.data.json.id).toBe('conv-1');
  });
});

describe('chat.createConversation', () => {
  it('passes the title to the service', async () => {
    mocked.createConversation.mockResolvedValue({ id: 'conv-1' } as never);

    const res = await post('/trpc/chat.createConversation', { title: 'Trip' });

    expect(res.status).toBe(200);
    expect(mocked.createConversation).toHaveBeenCalledWith(expect.anything(), 'user-1', 'Trip');
  });
});

describe('chat.updateConversation', () => {
  it('maps a missing conversation to NOT_FOUND', async () => {
    mocked.updateConversation.mockResolvedValue(null);

    const res = await post('/trpc/chat.updateConversation', {
      conversationId: 'conv-1',
      title: 'Renamed',
    });

    expect(res.status).toBe(404);
  });

  it('returns the updated conversation', async () => {
    mocked.updateConversation.mockResolvedValue({ id: 'conv-1', title: 'Renamed' } as never);

    const res = await post('/trpc/chat.updateConversation', {
      conversationId: 'conv-1',
      title: 'Renamed',
    });

    expect(res.status).toBe(200);
    expect(mocked.updateConversation).toHaveBeenCalledWith(
      expect.anything(),
      'conv-1',
      'user-1',
      'Renamed',
    );
  });
});

describe('chat.deleteConversation', () => {
  it('maps a missing conversation to NOT_FOUND', async () => {
    mocked.deleteConversation.mockResolvedValue(false);

    const res = await post('/trpc/chat.deleteConversation', { conversationId: 'conv-1' });

    expect(res.status).toBe(404);
  });

  it('reports success', async () => {
    mocked.deleteConversation.mockResolvedValue(true);

    const res = await post('/trpc/chat.deleteConversation', { conversationId: 'conv-1' });

    expect(res.status).toBe(200);
    const body = (await res.json()) as { result: { data: { json: { success: boolean } } } };
    expect(body.result.data.json).toEqual({ success: true });
  });
});

describe('chat.history', () => {
  it('maps a foreign conversation to NOT_FOUND', async () => {
    mocked.getHistory.mockResolvedValue(null);

    const res = await get('/trpc/chat.history', { conversationId: 'conv-1' });

    expect(res.status).toBe(404);
  });

  it('returns the messages', async () => {
    mocked.getHistory.mockResolvedValue([
      { id: 'msg-1', role: 'user', content: 'hi' } as never,
    ]);

    const res = await get('/trpc/chat.history', { conversationId: 'conv-1' });

    expect(res.status).toBe(200);
    const body = (await res.json()) as { result: { data: { json: unknown[] } } };
    expect(body.result.data.json).toHaveLength(1);
  });
});
