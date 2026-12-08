import { Hono } from 'hono';
import { describe, expect, it } from 'vitest';
import { AppError } from '@mera/config';
import { onError } from '../error';

const app = new Hono();
app.onError(onError);
app.get('/app-error', () => {
  throw new AppError(404, 'Agent not found');
});
app.get('/boom', () => {
  throw new Error('unexpected');
});

describe('onError', () => {
  it('maps an AppError to its status and message', async () => {
    const res = await app.request('/app-error');

    expect(res.status).toBe(404);
    expect(await res.json()).toEqual({ detail: 'Agent not found' });
  });

  it('maps anything else to a logged 500', async () => {
    const res = await app.request('/boom');

    expect(res.status).toBe(500);
    expect(await res.json()).toEqual({ detail: 'Internal server error' });
  });
});
