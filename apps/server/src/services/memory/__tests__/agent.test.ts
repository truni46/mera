import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('@mera/db', () => ({
  findMemoryById: vi.fn(),
  findUserSettings: vi.fn(),
  insertMemory: vi.fn(),
  insertMemoryOperation: vi.fn(),
  listMemoriesByUser: vi.fn(),
  searchMemories: vi.fn(),
  softDeleteMemoryById: vi.fn(),
  touchMemories: vi.fn(),
  updateMemoryById: vi.fn(),
}));

vi.mock('../../../integrations/ai/embeddings', () => ({
  getEmbeddingClient: () => ({ embed: async (texts: string[]) => texts.map(() => [0.1, 0.2]) }),
}));

import * as repo from '@mera/db';
import { createMemoryToolRegistry } from '../agent';

const db = {} as never;
let registry: ReturnType<typeof createMemoryToolRegistry>;

async function run(name: string, args: Record<string, unknown> = {}): Promise<string> {
  const tool = registry.get(name);
  if (tool === undefined) throw new Error(`missing tool ${name}`);
  const result = await tool.execute(args);
  if (typeof result !== 'string') throw new Error(`tool ${name} returned a non-string result`);
  return result;
}

beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(repo.insertMemoryOperation).mockResolvedValue(undefined);
  vi.mocked(repo.touchMemories).mockResolvedValue(undefined);
  registry = createMemoryToolRegistry(db, 'u1');
});

describe('memory tools', () => {
  it('list_memories returns the stored rows', async () => {
    vi.mocked(repo.listMemoriesByUser).mockResolvedValue([
      { id: 'm1', title: null, summary: 'Likes brevity', tags: [], state: 'active' },
    ] as never);

    const output = JSON.parse(await run('list_memories'));

    expect(repo.listMemoriesByUser).toHaveBeenCalledWith(db, 'u1', 50);
    expect(output).toEqual([{ id: 'm1', title: null, summary: 'Likes brevity', tags: [], state: 'active' }]);
  });

  it('create_memory inserts an active memory and records an agent operation', async () => {
    vi.mocked(repo.insertMemory).mockResolvedValue({ id: 'm1', summary: 'Likes tea' } as never);

    const output = JSON.parse(await run('create_memory', { summary: 'Likes tea', tags: ['food'] }));

    expect(repo.insertMemory).toHaveBeenCalledWith(
      db,
      expect.objectContaining({ userId: 'u1', summary: 'Likes tea', state: 'active', tags: ['food'] }),
    );
    expect(repo.insertMemoryOperation).toHaveBeenCalledWith(
      db,
      expect.objectContaining({ op: 'create', actor: 'agent', state: 'applied' }),
    );
    expect(output).toEqual({ id: 'm1', summary: 'Likes tea' });
  });

  it('update_memory refuses a memory that is not the user\u2019s', async () => {
    vi.mocked(repo.findMemoryById).mockResolvedValue({ id: 'm1', userId: 'other' } as never);

    expect(await run('update_memory', { memoryId: 'm1', summary: 'x' })).toBe('Error: memory not found');
    expect(repo.updateMemoryById).not.toHaveBeenCalled();
  });

  it('update_memory edits and locks the memory', async () => {
    vi.mocked(repo.findMemoryById).mockResolvedValue({
      id: 'm1',
      userId: 'u1',
      isDeleted: false,
      summary: 'old',
    } as never);
    vi.mocked(repo.updateMemoryById).mockResolvedValue({ id: 'm1', summary: 'new' } as never);

    await run('update_memory', { memoryId: 'm1', summary: 'new' });

    expect(repo.updateMemoryById).toHaveBeenCalledWith(
      db,
      'm1',
      expect.objectContaining({ summary: 'new', userLocked: true }),
    );
  });

  it('delete_memory soft-deletes and records the operation', async () => {
    vi.mocked(repo.softDeleteMemoryById).mockResolvedValue({ id: 'm1' } as never);

    expect(JSON.parse(await run('delete_memory', { memoryId: 'm1' }))).toEqual({
      id: 'm1',
      deleted: true,
    });
    expect(repo.insertMemoryOperation).toHaveBeenCalledWith(
      db,
      expect.objectContaining({ op: 'delete', actor: 'agent' }),
    );
  });

  it('delete_memory reports a missing memory', async () => {
    vi.mocked(repo.softDeleteMemoryById).mockResolvedValue(null);

    expect(await run('delete_memory', { memoryId: 'm1' })).toBe('Error: memory not found');
  });

  it('search_memories returns the recalled memories', async () => {
    vi.mocked(repo.searchMemories).mockResolvedValue([
      { id: 'm1', title: null, summary: 'Likes brevity', details: null, distance: 0.1 },
    ]);

    const output = JSON.parse(await run('search_memories', { query: 'tone' }));

    expect(output).toEqual([{ id: 'm1', summary: 'Likes brevity' }]);
  });
});
