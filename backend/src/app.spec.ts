import { describe, expect, it } from 'vitest';
import request from 'supertest';
import { buildApp } from './app';

describe('app bootstrap', () => {
  it('rejects an invalid register body with a FastAPI-shaped error', async () => {
    const res = await request(buildApp()).post('/api/v1/auth/register').send({ email: 'nope' });

    expect(res.status).toBe(422);
    expect(res.body).toEqual({ detail: 'Invalid payload' });
  });
});
