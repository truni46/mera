import { describe, expect, it, vi } from 'vitest';

vi.mock('../../modules/system/service', () => ({ checkDatabase: vi.fn() }));

import { buildApi } from '../app';
import * as systemService from '../../modules/system/service';

interface Envelope {
  success: boolean;
  data?: unknown;
  code?: string;
}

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

describe('GET /api/v1/health', () => {
  it('reports healthy when the database answers', async () => {
    vi.mocked(systemService.checkDatabase).mockResolvedValue(true);

    const res = await buildApi().request('/api/v1/health');

    expect(res.status).toBe(200);
    const body = (await res.json()) as Envelope;
    expect(body).toMatchObject({ success: true, data: { status: 'ok', db: 'connected' } });
  });

  it('reports 503 when the database does not answer', async () => {
    vi.mocked(systemService.checkDatabase).mockResolvedValue(false);

    const res = await buildApi().request('/api/v1/health');

    expect(res.status).toBe(503);
    const body = (await res.json()) as Envelope;
    expect(body).toMatchObject({ success: true, data: { status: 'degraded', db: 'disconnected' } });
  });
});

describe('GET /api/v1/me', () => {
  it('rejects a request without an API key', async () => {
    const res = await buildApi().request('/api/v1/me');

    expect(res.status).toBe(401);
    const body = (await res.json()) as Envelope;
    expect(body).toMatchObject({ success: false, code: 'UNAUTHORIZED' });
  });
});
