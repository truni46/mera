import { beforeEach, describe, expect, it, vi } from 'vitest';
import request from 'supertest';

vi.mock('../conversation/service', () => ({
  ownsConversation: vi.fn(),
}));

vi.mock('./repository', () => ({
  listByConversation: vi.fn(),
}));

vi.mock('../auth/repository', () => ({
  findIdByEmail: vi.fn(),
  findByEmailWithHash: vi.fn(),
  findById: vi.fn(),
  insertUser: vi.fn(),
}));

import { buildApp } from '../../app';
import * as authRepository from '../auth/repository';
import * as conversationService from '../conversation/service';
import * as repository from './repository';
import { createAccessToken } from '../auth/service';

const app = buildApp({ checkDb: async () => true });
const mocked = vi.mocked(repository);
const mockedConversations = vi.mocked(conversationService);
const mockedAuth = vi.mocked(authRepository);

const AUTH_HEADER = `Bearer ${createAccessToken('user-1')}`;

beforeEach(() => {
  vi.resetAllMocks();
  mockedAuth.findById.mockResolvedValue({
    id: 'user-1',
    email: 'demo@mera.app',
    username: 'demo',
    fullName: 'Demo User',
    role: 'user',
    preferences: null,
  });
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
