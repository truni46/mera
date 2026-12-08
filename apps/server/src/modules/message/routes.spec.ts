import { beforeEach, describe, expect, it, vi } from 'vitest';
import request from 'supertest';

vi.mock('../conversation/service', () => ({
  ownsConversation: vi.fn(),
}));

vi.mock('./repository', () => ({
  listByConversation: vi.fn(),
}));

vi.mock('./chat', () => ({
  streamChat: vi.fn(),
}));

vi.mock('../../auth', () => ({
  auth: { api: { getSession: vi.fn() } },
}));

import { buildApp } from '../../app';
import * as conversationService from '../conversation/service';
import * as repository from './repository';
import * as chat from './chat';
import { mockSession } from '../../test/auth';

const app = buildApp({ checkDb: async () => true });
const mocked = vi.mocked(repository);
const mockedConversations = vi.mocked(conversationService);
const mockedChat = vi.mocked(chat);

const AUTH_HEADER = 'Bearer test-session';

beforeEach(() => {
  vi.resetAllMocks();
  mockSession();
});

describe('GET /api/v1/messages/:conversationId', () => {
  it('requires authentication', async () => {
    const res = await request(app).get('/api/v1/messages/conv-1');
    expect(res.status).toBe(401);
  });

  it('returns the history of an owned conversation', async () => {
    mockedConversations.ownsConversation.mockResolvedValue(true);
    mocked.listByConversation.mockResolvedValue([
      {
        id: 'msg-1',
        conversationId: 'conv-1',
        role: 'user',
        content: 'hello',
        model: null,
        parentId: null,
        createdAt: '2026-12-03T00:00:00.000Z',
        metadata: null,
      },
    ]);

    const res = await request(app).get('/api/v1/messages/conv-1').set('Authorization', AUTH_HEADER);

    expect(res.status).toBe(200);
    expect(res.body).toHaveLength(1);
    expect(res.body[0].content).toBe('hello');
  });

  it('returns an empty list for an owned conversation with no messages', async () => {
    mockedConversations.ownsConversation.mockResolvedValue(true);
    mocked.listByConversation.mockResolvedValue([]);

    const res = await request(app).get('/api/v1/messages/conv-1').set('Authorization', AUTH_HEADER);

    expect(res.status).toBe(200);
    expect(res.body).toEqual([]);
  });

  it('refuses to read a conversation owned by someone else', async () => {
    mockedConversations.ownsConversation.mockResolvedValue(false);

    const res = await request(app)
      .get('/api/v1/messages/conv-someone-else')
      .set('Authorization', AUTH_HEADER);

    expect(res.status).toBe(404);
    expect(res.body).toEqual({ detail: 'Conversation not found' });
    expect(mocked.listByConversation).not.toHaveBeenCalled();
  });
});

describe('POST /api/v1/messages/chat/completions', () => {
  it('requires authentication', async () => {
    const res = await request(app)
      .post('/api/v1/messages/chat/completions')
      .send({ message: 'hi', conversationId: 'conv-1' });

    expect(res.status).toBe(401);
  });

  it('rejects a body without a message', async () => {
    const res = await request(app)
      .post('/api/v1/messages/chat/completions')
      .set('Authorization', AUTH_HEADER)
      .send({ conversationId: 'conv-1' });

    expect(res.status).toBe(422);
    expect(mockedChat.streamChat).not.toHaveBeenCalled();
  });

  it('streams the turn as text/event-stream', async () => {
    mockedChat.streamChat.mockImplementation(async function* () {
      yield { chunk: 'Hel' };
      yield { chunk: 'lo' };
      yield { done: true, fullResponse: 'Hello', sources: [] };
    });

    const res = await request(app)
      .post('/api/v1/messages/chat/completions')
      .set('Authorization', AUTH_HEADER)
      .send({ message: 'hi', conversationId: 'conv-1' });

    expect(res.status).toBe(200);
    expect(res.headers['content-type']).toContain('text/event-stream');
    expect(res.text).toContain('data: {"chunk":"Hel"}');
    expect(res.text).toContain('"done":true');
    expect(mockedChat.streamChat).toHaveBeenCalledWith('user-1', {
      input: 'hi',
      conversationId: 'conv-1',
      documentIds: undefined,
    });
  });

  it('reports a failure as an error event rather than a broken stream', async () => {
    mockedChat.streamChat.mockImplementation(async function* () {
      throw new Error('model unavailable');
    });

    const res = await request(app)
      .post('/api/v1/messages/chat/completions')
      .set('Authorization', AUTH_HEADER)
      .send({ message: 'hi', conversationId: 'conv-1' });

    expect(res.status).toBe(200);
    expect(res.text).toContain('"error":"model unavailable"');
  });
});
