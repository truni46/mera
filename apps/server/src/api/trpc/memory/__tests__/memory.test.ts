import { beforeEach, describe, expect, it, vi } from 'vitest';
import superjson from 'superjson';

vi.mock('../../../../services/memory', () => ({
  deleteMemory: vi.fn(),
  getMemory: vi.fn(),
  getMemorySettings: vi.fn(),
  listMemories: vi.fn(),
  listMemoryOperations: vi.fn(),
  resolveMemoryOperation: vi.fn(),
  updateMemory: vi.fn(),
  updateMemorySettings: vi.fn(),
}));

vi.mock('../../../../auth', () => ({ auth: { api: { getSession: vi.fn() } } }));

import { buildApi } from '../../../app';
import * as memoryService from '../../../../services/memory';
import { mockSession } from '../../../../test/auth';

const app = buildApi();
const mocked = vi.mocked(memoryService);
const AUTH_HEADER = { authorization: 'Bearer test-session' };
const JSON_HEADER = { ...AUTH_HEADER, 'content-type': 'application/json' };

function get(path: string, input: unknown) {
  return app.request(`${path}?input=${encodeURIComponent(superjson.stringify(input))}`, {
    headers: AUTH_HEADER,
  });
}

function post(path: string, input: unknown) {
  return app.request(path, {
    method: 'POST',
    headers: JSON_HEADER,
    body: superjson.stringify(input),
  });
}

const MEMORY = { id: 'm1', summary: 'Likes brevity' };

beforeEach(() => {
  vi.resetAllMocks();
  mockSession();
});

describe('memory.list', () => {
  it('requires authentication', async () => {
    const res = await app.request('/trpc/memory.list');

    expect(res.status).toBe(401);
  });

  it('returns the service result', async () => {
    mocked.listMemories.mockResolvedValue([MEMORY] as never);

    const res = await app.request('/trpc/memory.list', { headers: AUTH_HEADER });

    expect(res.status).toBe(200);
    const body = (await res.json()) as { result: { data: { json: unknown[] } } };
    expect(body.result.data.json).toHaveLength(1);
  });
});

describe('memory.get', () => {
  it('maps a missing memory to NOT_FOUND', async () => {
    mocked.getMemory.mockResolvedValue(null);

    const res = await get('/trpc/memory.get', { memoryId: 'm1' });

    expect(res.status).toBe(404);
  });
});

describe('memory.update', () => {
  it('splits the id from the fields and locks via the service', async () => {
    mocked.updateMemory.mockResolvedValue(MEMORY as never);

    const res = await post('/trpc/memory.update', { memoryId: 'm1', summary: 'Shorter' });

    expect(res.status).toBe(200);
    expect(mocked.updateMemory).toHaveBeenCalledWith(expect.anything(), 'user-1', 'm1', {
      summary: 'Shorter',
    });
  });

  it('maps a missing memory to NOT_FOUND', async () => {
    mocked.updateMemory.mockResolvedValue(null);

    const res = await post('/trpc/memory.update', { memoryId: 'm1', summary: 'x' });

    expect(res.status).toBe(404);
  });
});

describe('memory.delete', () => {
  it('reports success', async () => {
    mocked.deleteMemory.mockResolvedValue(true);

    const res = await post('/trpc/memory.delete', { memoryId: 'm1' });

    expect(res.status).toBe(200);
    expect(mocked.deleteMemory).toHaveBeenCalledWith(expect.anything(), 'user-1', 'm1');
  });
});

describe('memory.settings', () => {
  it('returns the settings', async () => {
    mocked.getMemorySettings.mockResolvedValue({ enabled: true });

    const res = await app.request('/trpc/memory.settings', { headers: AUTH_HEADER });

    expect(res.status).toBe(200);
  });

  it('passes an update to the service', async () => {
    mocked.updateMemorySettings.mockResolvedValue({ enabled: true });

    const res = await post('/trpc/memory.updateSettings', { enabled: true });

    expect(res.status).toBe(200);
    expect(mocked.updateMemorySettings).toHaveBeenCalledWith(expect.anything(), 'user-1', {
      enabled: true,
    });
  });
});

describe('memory.operations', () => {
  it('returns the review queue', async () => {
    mocked.listMemoryOperations.mockResolvedValue([]);

    const res = await app.request('/trpc/memory.operations', { headers: AUTH_HEADER });

    expect(res.status).toBe(200);
  });

  it('maps an unknown operation to NOT_FOUND', async () => {
    mocked.resolveMemoryOperation.mockResolvedValue(false);

    const res = await post('/trpc/memory.resolveOperation', {
      operationId: 'op1',
      decision: 'apply',
    });

    expect(res.status).toBe(404);
  });

  it('resolves a known operation', async () => {
    mocked.resolveMemoryOperation.mockResolvedValue(true);

    const res = await post('/trpc/memory.resolveOperation', {
      operationId: 'op1',
      decision: 'reject',
    });

    expect(res.status).toBe(200);
    expect(mocked.resolveMemoryOperation).toHaveBeenCalledWith(
      expect.anything(),
      'user-1',
      'op1',
      'reject',
    );
  });
});
