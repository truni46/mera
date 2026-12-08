import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../../../modules/knowledge/pipeline', () => ({
  runChunking: vi.fn(),
  runEmbedding: vi.fn(),
}));

import { env } from '@mera/config';
import { buildApi } from '../../app';
import * as pipeline from '../../../modules/knowledge/pipeline';

const app = buildApi();
const mocked = vi.mocked(pipeline);

const job = { documentId: 'doc-1', fileId: 'file-1', taskId: 'task-1', userId: 'user-1' };

async function post(path: string, body: unknown, token?: string): Promise<Response> {
  return app.request(path, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      ...(token ? { 'x-internal-token': token } : {}),
    },
    body: JSON.stringify(body),
  });
}

beforeEach(() => {
  vi.resetAllMocks();
});

describe('POST /webapi/async/knowledge/chunk', () => {
  it('rejects a request without the internal token', async () => {
    const res = await post('/webapi/async/knowledge/chunk', job);

    expect(res.status).toBe(401);
    expect(mocked.runChunking).not.toHaveBeenCalled();
  });

  it('rejects an invalid payload', async () => {
    const res = await post('/webapi/async/knowledge/chunk', { nope: 1 }, env.internal.token);

    expect(res.status).toBe(422);
    expect(mocked.runChunking).not.toHaveBeenCalled();
  });

  it('runs chunking and reports success', async () => {
    mocked.runChunking.mockResolvedValue(undefined);

    const res = await post('/webapi/async/knowledge/chunk', job, env.internal.token);

    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ success: true });
    expect(mocked.runChunking).toHaveBeenCalledWith(job);
  });

  it('reports a business failure as success:false', async () => {
    mocked.runChunking.mockRejectedValue(new Error('No chunk found in this file.'));

    const res = await post('/webapi/async/knowledge/chunk', job, env.internal.token);

    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ success: false, message: 'No chunk found in this file.' });
  });
});

describe('POST /webapi/async/knowledge/embed', () => {
  it('runs embedding and reports success', async () => {
    mocked.runEmbedding.mockResolvedValue(undefined);

    const res = await post('/webapi/async/knowledge/embed', job, env.internal.token);

    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ success: true });
    expect(mocked.runEmbedding).toHaveBeenCalledWith(job);
  });
});
