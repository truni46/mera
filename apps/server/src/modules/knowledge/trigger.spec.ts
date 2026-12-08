import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('./repository', () => ({
  createTask: vi.fn(),
  setFileTasks: vi.fn(),
  updateTask: vi.fn(),
  mergeDocumentMetadata: vi.fn(),
}));

vi.mock('../../common/internalJwt', () => ({
  signInternalJwt: vi.fn(async () => 'signed-jwt'),
}));

import { env } from '@mera/config';
import * as repository from './repository';
import { triggerChunking, triggerEmbedding } from './trigger';

const mocked = vi.mocked(repository);
const job = { documentId: 'doc-1', fileId: 'file-1', userId: 'user-1' };

type FetchInit = { body: string; headers: Record<string, string> };

beforeEach(() => {
  vi.resetAllMocks();
  mocked.createTask.mockResolvedValue('task-1');
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('triggerChunking', () => {
  it('creates the task, links it to the file, then calls the async router', async () => {
    const fetchMock = vi.fn(
      async (_url: string, _init: FetchInit) => new Response('{}', { status: 200 }),
    );
    vi.stubGlobal('fetch', fetchMock);

    const taskId = await triggerChunking(job);

    expect(taskId).toBe('task-1');
    expect(mocked.createTask).toHaveBeenCalledWith('user-1', 'chunking', 'processing');
    expect(mocked.setFileTasks).toHaveBeenCalledWith('file-1', { chunkTaskId: 'task-1' });

    const [url, init] = fetchMock.mock.calls[0]!;
    expect(url).toBe(`${env.internal.appUrl}/webapi/async/knowledge/chunk`);
    expect(init.headers.Authorization).toBe('Bearer signed-jwt');
    expect(JSON.parse(init.body)).toEqual({ ...job, taskId: 'task-1' });
  });

  it('marks the task failed when the async router is unreachable', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response('boom', { status: 503 })));

    await expect(triggerChunking(job)).rejects.toThrow(/503/);
    expect(mocked.updateTask).toHaveBeenCalledWith(
      'task-1',
      expect.objectContaining({ status: 'error' }),
    );
    expect(mocked.mergeDocumentMetadata).toHaveBeenCalledWith(
      'doc-1',
      'user-1',
      expect.objectContaining({ embeddingStatus: 'failed' }),
    );
  });
});

describe('triggerEmbedding', () => {
  it('calls the embed endpoint with the task id', async () => {
    const fetchMock = vi.fn(
      async (_url: string, _init: FetchInit) => new Response('{}', { status: 200 }),
    );
    vi.stubGlobal('fetch', fetchMock);

    await triggerEmbedding(job);

    expect(mocked.createTask).toHaveBeenCalledWith('user-1', 'embedding', 'processing');
    expect(mocked.setFileTasks).toHaveBeenCalledWith('file-1', { embeddingTaskId: 'task-1' });
    const [url] = fetchMock.mock.calls[0]!;
    expect(url).toBe(`${env.internal.appUrl}/webapi/async/knowledge/embed`);
  });
});
