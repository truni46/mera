import { describe, expect, it } from 'vitest';
import { buildApi } from '../app';

describe('Hono API surface', () => {
  it('serves webapi health with a request id header', async () => {
    const res = await buildApi().request('/webapi/health');

    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ status: 'ok', surface: 'webapi' });
    expect(res.headers.get('x-request-id')).toBeTruthy();
  });

  it('echoes an inbound request id', async () => {
    const res = await buildApi().request('/webapi/health', {
      headers: { 'x-request-id': 'test-id-123' },
    });

    expect(res.headers.get('x-request-id')).toBe('test-id-123');
  });

  it('returns a 404 envelope for unknown paths', async () => {
    const res = await buildApi().request('/nope');

    expect(res.status).toBe(404);
    expect(await res.json()).toEqual({ detail: 'Not found' });
  });
});
