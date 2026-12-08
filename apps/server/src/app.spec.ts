import { describe, expect, it } from 'vitest';
import request from 'supertest';
import { buildApp } from './app';

describe('native routes', () => {
  it('reports healthy when the database answers', async () => {
    const res = await request(buildApp({ checkDb: async () => true })).get('/api/v1/health');

    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ status: 'ok', db: 'connected' });
  });

  it('reports 503 when the database does not answer', async () => {
    const res = await request(buildApp({ checkDb: async () => false })).get('/api/v1/health');

    expect(res.status).toBe(503);
    expect(res.body).toMatchObject({ status: 'degraded', db: 'disconnected' });
  });

  it('answers 404 with the not-found error body', async () => {
    const res = await request(buildApp({ checkDb: async () => true })).get('/nope');

    expect(res.status).toBe(404);
    expect(res.body).toEqual({ detail: 'Not found' });
  });
});
