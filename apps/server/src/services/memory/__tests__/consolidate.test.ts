import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('@mera/db', () => ({
  findMemoryById: vi.fn(),
  findMemoryEntityIdByName: vi.fn(),
  insertMemory: vi.fn(),
  insertMemoryEntity: vi.fn(),
  insertMemoryEntityName: vi.fn(),
  insertMemoryOperation: vi.fn(),
  searchMemories: vi.fn(),
  updateMemoryById: vi.fn(),
  upsertMemoryEdge: vi.fn(),
}));

vi.mock('../../../integrations/ai/embeddings', () => ({
  getEmbeddingClient: () => ({ embed: async (texts: string[]) => texts.map(() => [0.1, 0.2]) }),
}));

import * as repo from '@mera/db';
import { consolidateCandidates } from '../consolidate';

const db = {} as never;

beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(repo.insertMemoryOperation).mockResolvedValue(undefined);
  vi.mocked(repo.insertMemoryEntityName).mockResolvedValue(undefined);
  vi.mocked(repo.upsertMemoryEdge).mockResolvedValue(undefined);
  vi.mocked(repo.findMemoryEntityIdByName).mockResolvedValue(null);
});

describe('consolidateCandidates', () => {
  it('creates a new active memory above the confidence gate', async () => {
    vi.mocked(repo.searchMemories).mockResolvedValue([]);
    vi.mocked(repo.insertMemory).mockResolvedValue({ id: 'm1' } as never);

    const result = await consolidateCandidates(db, 'u1', [
      { summary: 'Likes brevity', confidence: 0.9 },
    ]);

    expect(result.created).toBe(1);
    expect(repo.insertMemory).toHaveBeenCalledWith(
      db,
      expect.objectContaining({ userId: 'u1', state: 'active', summary: 'Likes brevity' }),
    );
    expect(repo.insertMemoryOperation).toHaveBeenCalledWith(
      db,
      expect.objectContaining({ op: 'create', actor: 'pipeline', state: 'applied' }),
    );
  });

  it('holds a low-confidence memory in the review queue', async () => {
    vi.mocked(repo.searchMemories).mockResolvedValue([]);
    vi.mocked(repo.insertMemory).mockResolvedValue({ id: 'm1' } as never);

    const result = await consolidateCandidates(db, 'u1', [{ summary: 'Maybe', confidence: 0.2 }]);

    expect(result.pending).toBe(1);
    expect(repo.insertMemory).toHaveBeenCalledWith(
      db,
      expect.objectContaining({ state: 'captured' }),
    );
    expect(repo.insertMemoryOperation).toHaveBeenCalledWith(
      db,
      expect.objectContaining({ state: 'pending' }),
    );
  });

  it('merges a near-duplicate into the existing memory', async () => {
    vi.mocked(repo.searchMemories).mockResolvedValue([
      { id: 'm1', title: null, summary: 'old', details: null, distance: 0.02 },
    ]);
    vi.mocked(repo.findMemoryById).mockResolvedValue({
      id: 'm1',
      userLocked: false,
      title: null,
      summary: 'old',
      details: null,
    } as never);
    vi.mocked(repo.updateMemoryById).mockResolvedValue({ id: 'm1' } as never);

    const result = await consolidateCandidates(db, 'u1', [
      { summary: 'old-ish', confidence: 0.9 },
    ]);

    expect(result.updated).toBe(1);
    expect(repo.updateMemoryById).toHaveBeenCalledWith(
      db,
      'm1',
      expect.objectContaining({ summary: 'old-ish' }),
    );
    expect(repo.insertMemoryOperation).toHaveBeenCalledWith(
      db,
      expect.objectContaining({ op: 'update' }),
    );
  });

  it('leaves a user-locked memory untouched', async () => {
    vi.mocked(repo.searchMemories).mockResolvedValue([
      { id: 'm1', title: null, summary: 'old', details: null, distance: 0.01 },
    ]);
    vi.mocked(repo.findMemoryById).mockResolvedValue({ id: 'm1', userLocked: true } as never);

    const result = await consolidateCandidates(db, 'u1', [{ summary: 'x', confidence: 0.9 }]);

    expect(result.skipped).toBe(1);
    expect(repo.updateMemoryById).not.toHaveBeenCalled();
  });

  it('skips a candidate with an empty summary', async () => {
    const result = await consolidateCandidates(db, 'u1', [{ summary: '   ' }]);

    expect(result.skipped).toBe(1);
  });

  it('resolves a mentioned entity and links the memory to it', async () => {
    vi.mocked(repo.searchMemories).mockResolvedValue([]);
    vi.mocked(repo.insertMemory)
      .mockResolvedValueOnce({ id: 'fact' } as never)
      .mockResolvedValueOnce({ id: 'ent-memory' } as never);
    vi.mocked(repo.insertMemoryEntity).mockResolvedValue({ id: 'ent' } as never);

    await consolidateCandidates(db, 'u1', [
      {
        summary: 'Works at Acme',
        confidence: 0.9,
        entities: [{ name: 'Acme', type: 'organization' }],
      },
    ]);

    expect(repo.insertMemoryEntity).toHaveBeenCalledWith(
      db,
      expect.objectContaining({
        userId: 'u1',
        userMemoryId: 'ent-memory',
        name: 'Acme',
        type: 'organization',
      }),
    );
    expect(repo.insertMemoryEntityName).toHaveBeenCalledWith(
      db,
      expect.objectContaining({ entityId: 'ent', normalized: 'acme', sourceMemoryId: 'fact' }),
    );
    expect(repo.upsertMemoryEdge).toHaveBeenCalledWith(
      db,
      expect.objectContaining({
        sourceMemoryId: 'fact',
        targetMemoryId: 'ent-memory',
        relation: 'mentions',
      }),
    );
  });

  it('reuses an existing entity instead of creating a new one', async () => {
    vi.mocked(repo.searchMemories).mockResolvedValue([]);
    vi.mocked(repo.insertMemory).mockResolvedValue({ id: 'fact' } as never);
    vi.mocked(repo.findMemoryEntityIdByName).mockResolvedValue({
      entityId: 'ent',
      userMemoryId: 'ent-memory',
    });

    await consolidateCandidates(db, 'u1', [
      { summary: 'Acme raised a round', confidence: 0.9, entities: [{ name: 'Acme' }] },
    ]);

    expect(repo.insertMemoryEntity).not.toHaveBeenCalled();
    expect(repo.upsertMemoryEdge).toHaveBeenCalledWith(
      db,
      expect.objectContaining({ sourceMemoryId: 'fact', targetMemoryId: 'ent-memory' }),
    );
  });
});
