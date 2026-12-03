import { describe, expect, it } from 'vitest';
import request from 'supertest';
import { buildApp } from './app';

const app = buildApp({ pythonUrl: 'http://127.0.0.1:1', checkDb: async () => true });

describe('cors', () => {
  it('allows the configured frontend origin with credentials', async () => {
    const res = await request(app).get('/api/v1/health').set('Origin', 'http://localhost:5173');

    expect(res.headers['access-control-allow-origin']).toBe('http://localhost:5173');
    expect(res.headers['access-control-allow-credentials']).toBe('true');
  });

  it('does not echo an unknown origin', async () => {
    const res = await request(app).get('/api/v1/health').set('Origin', 'http://evil.example.com');

    expect(res.headers['access-control-allow-origin']).toBeUndefined();
  });

  it('answers a preflight request', async () => {
    const res = await request(app)
      .options('/api/v1/conversations')
      .set('Origin', 'http://localhost:5173')
      .set('Access-Control-Request-Method', 'POST')
      .set('Access-Control-Request-Headers', 'authorization,content-type');

    expect(res.status).toBe(204);
    expect(res.headers['access-control-allow-origin']).toBe('http://localhost:5173');
    expect(res.headers['access-control-allow-methods']).toContain('POST');
  });
});
