import { beforeEach, describe, expect, it, vi } from 'vitest';
import request from 'supertest';

vi.mock('./retrieval', () => ({
  retrieveKnowledge: vi.fn(),
}));

vi.mock('../../auth', () => ({
  auth: { api: { getSession: vi.fn() } },
}));

import { buildApp } from '../../app';
import * as retrieval from './retrieval';
import { mockSession } from '../../test/auth';

const app = buildApp({ checkDb: async () => true });
const mocked = vi.mocked(retrieval);

const AUTH_HEADER = 'Bearer test-session';

beforeEach(() => {
  vi.resetAllMocks();
  mockSession();
});

describe('POST /api/v1/knowledge/search', () => {
  it('requires authentication', async () => {
    const res = await request(app).post('/api/v1/knowledge/search').send({ query: 'hello' });
    expect(res.status).toBe(401);
  });

  it('rejects an empty query', async () => {
    const res = await request(app)
      .post('/api/v1/knowledge/search')
      .set('Authorization', AUTH_HEADER)
      .send({ query: '' });

    expect(res.status).toBe(422);
    expect(mocked.retrieveKnowledge).not.toHaveBeenCalled();
  });

  it('returns the retrieved chunks scoped to the user', async () => {
    mocked.retrieveKnowledge.mockResolvedValue([
      { chunkId: 'c1', documentId: 'd1', filename: 'a.md', pageIndex: 0, score: 0.9, text: 'hi' },
    ]);

    const res = await request(app)
      .post('/api/v1/knowledge/search')
      .set('Authorization', AUTH_HEADER)
      .send({ query: 'hello', documentIds: ['d1'], topK: 3 });

    expect(res.status).toBe(200);
    expect(res.body[0].chunkId).toBe('c1');
    expect(mocked.retrieveKnowledge).toHaveBeenCalledWith('user-1', 'hello', {
      documentIds: ['d1'],
      topK: 3,
      minScore: undefined,
    });
  });
});
