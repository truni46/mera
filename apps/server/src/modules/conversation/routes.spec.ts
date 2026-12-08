import { beforeEach, describe, expect, it, vi } from 'vitest';
import request from 'supertest';

vi.mock('./repository', () => ({
  create: vi.fn(),
  listByUser: vi.fn(),
  findById: vi.fn(),
  update: vi.fn(),
  remove: vi.fn(),
}));

vi.mock('../auth/repository', () => ({
  findIdByEmail: vi.fn(),
  findByEmailWithHash: vi.fn(),
  findById: vi.fn(),
  insertUser: vi.fn(),
}));

import { buildApp } from '../../app';
import * as authRepository from '../auth/repository';
import * as repository from './repository';
import { createAccessToken } from '../auth/service';

const app = buildApp({ checkDb: async () => true });
const mocked = vi.mocked(repository);
const mockedAuth = vi.mocked(authRepository);

const AUTH_HEADER = `Bearer ${createAccessToken('user-1')}`;

const CONVERSATION = {
  id: 'conv-1',
  title: 'Quarterly report',
  projectId: null,
  userId: 'user-1',
  createdAt: '2026-12-03T00:00:00.000Z',
  updatedAt: '2026-12-03T00:00:00.000Z',
  metadata: null,
};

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

describe('conversation routes', () => {
  it('requires authentication', async () => {
    const res = await request(app).get('/api/v1/conversations');
    expect(res.status).toBe(401);
  });

  it('lists the current user conversations', async () => {
    mocked.listByUser.mockResolvedValue([CONVERSATION]);

    const res = await request(app).get('/api/v1/conversations').set('Authorization', AUTH_HEADER);

    expect(res.status).toBe(200);
    expect(res.body).toEqual([CONVERSATION]);
    expect(mocked.listByUser).toHaveBeenCalledWith('user-1');
  });

  it('creates a conversation with 201 and the Python default title', async () => {
    mocked.create.mockResolvedValue(CONVERSATION);

    const res = await request(app)
      .post('/api/v1/conversations')
      .set('Authorization', AUTH_HEADER)
      .send({});

    expect(res.status).toBe(201);
    expect(mocked.create).toHaveBeenCalledWith('user-1', undefined, undefined);
    expect(res.body).toEqual(CONVERSATION);
  });

  it('passes a projectId through on create', async () => {
    mocked.create.mockResolvedValue({ ...CONVERSATION, projectId: 'proj-1' });

    await request(app)
      .post('/api/v1/conversations')
      .set('Authorization', AUTH_HEADER)
      .send({ title: 'Scoped', projectId: 'proj-1' });

    expect(mocked.create).toHaveBeenCalledWith('user-1', 'Scoped', 'proj-1');
  });

  it('returns 404 for a conversation the user does not own', async () => {
    mocked.findById.mockResolvedValue(null);

    const res = await request(app)
      .get('/api/v1/conversations/conv-other')
      .set('Authorization', AUTH_HEADER);

    expect(res.status).toBe(404);
    expect(res.body).toEqual({ detail: 'Conversation not found' });
  });

  it('only sends the fields the client actually set on PATCH', async () => {
    mocked.update.mockResolvedValue({ ...CONVERSATION, title: 'Renamed' });

    await request(app)
      .patch('/api/v1/conversations/conv-1')
      .set('Authorization', AUTH_HEADER)
      .send({ title: 'Renamed' });

    expect(mocked.update).toHaveBeenCalledWith('conv-1', 'user-1', { title: 'Renamed' });
  });

  it('does not blank fields that were left out of the PATCH body', async () => {
    mocked.findById.mockResolvedValue(CONVERSATION);

    await request(app)
      .patch('/api/v1/conversations/conv-1')
      .set('Authorization', AUTH_HEADER)
      .send({});

    expect(mocked.update).not.toHaveBeenCalled();
    expect(mocked.findById).toHaveBeenCalledWith('conv-1', 'user-1');
  });

  it('returns 404 on PATCH when the conversation is not owned', async () => {
    mocked.update.mockResolvedValue(null);

    const res = await request(app)
      .patch('/api/v1/conversations/conv-other')
      .set('Authorization', AUTH_HEADER)
      .send({ title: 'x' });

    expect(res.status).toBe(404);
  });

  it('deletes with 204', async () => {
    mocked.remove.mockResolvedValue(true);

    const res = await request(app)
      .delete('/api/v1/conversations/conv-1')
      .set('Authorization', AUTH_HEADER);

    expect(res.status).toBe(204);
    expect(res.body).toEqual({});
  });

  it('returns 404 when deleting something not owned', async () => {
    mocked.remove.mockResolvedValue(false);

    const res = await request(app)
      .delete('/api/v1/conversations/conv-other')
      .set('Authorization', AUTH_HEADER);

    expect(res.status).toBe(404);
  });
});
