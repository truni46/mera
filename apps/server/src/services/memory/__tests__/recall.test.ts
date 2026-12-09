import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('@mera/db', () => ({
  findUserSettings: vi.fn(),
  searchMemories: vi.fn(),
  touchMemories: vi.fn(),
}));

vi.mock('../../../integrations/ai/embeddings', () => ({
  getEmbeddingClient: () => ({ embed: async () => [[0.1, 0.2, 0.3]] }),
}));

import * as repo from '@mera/db';
import { memoryFor, recallMemories } from '../recall';

const db = {} as never;

beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(repo.touchMemories).mockResolvedValue(undefined);
  vi.mocked(repo.findUserSettings).mockResolvedValue({ memory: { enabled: true } } as never);
});

describe('recallMemories', () => {
  it('embeds the query, filters by score and bumps access', async () => {
    vi.mocked(repo.searchMemories).mockResolvedValue([
      { id: 'm1', title: 't', summary: 'Prefers concise answers', details: null, distance: 0.1 },
      { id: 'm2', title: null, summary: 'Far away', details: null, distance: 0.9 },
    ]);

    const memories = await recallMemories(db, 'user-1', 'how should you answer?');

    expect(repo.searchMemories).toHaveBeenCalledWith(db, 'user-1', [0.1, 0.2, 0.3], { topK: 5 });
    expect(memories).toHaveLength(1);
    expect(memories[0]).toMatchObject({ id: 'm1', text: 'Prefers concise answers' });
    expect(memories[0]!.score).toBeCloseTo(0.9);
    expect(repo.touchMemories).toHaveBeenCalledWith(db, ['m1']);
  });

  it('returns nothing for a blank query without embedding', async () => {
    const memories = await recallMemories(db, 'user-1', '   ');

    expect(memories).toEqual([]);
    expect(repo.searchMemories).not.toHaveBeenCalled();
  });

  it('falls back to details when there is no summary', async () => {
    vi.mocked(repo.searchMemories).mockResolvedValue([
      { id: 'm1', title: null, summary: null, details: 'Detail text', distance: 0.2 },
    ]);

    const memories = await recallMemories(db, 'user-1', 'q');

    expect(memories[0]?.text).toBe('Detail text');
  });
});

describe('memoryFor', () => {
  it('returns a rendered block when memories match', async () => {
    vi.mocked(repo.searchMemories).mockResolvedValue([
      { id: 'm1', title: null, summary: 'Likes brevity', details: null, distance: 0.2 },
    ]);

    const context = await memoryFor(db, 'user-1', 'q');

    expect(context).toContain('Likes brevity');
  });

  it('returns undefined when nothing matches', async () => {
    vi.mocked(repo.searchMemories).mockResolvedValue([]);

    expect(await memoryFor(db, 'user-1', 'q')).toBeUndefined();
  });

  it('swallows recall errors and returns undefined', async () => {
    vi.mocked(repo.searchMemories).mockRejectedValue(new Error('boom'));

    expect(await memoryFor(db, 'user-1', 'q')).toBeUndefined();
  });

  it('returns undefined when memory is disabled', async () => {
    vi.mocked(repo.findUserSettings).mockResolvedValue({ memory: { enabled: false } } as never);

    expect(await memoryFor(db, 'user-1', 'q')).toBeUndefined();
    expect(repo.searchMemories).not.toHaveBeenCalled();
  });

  it('lets an agent turn recall even when the user default is off', async () => {
    vi.mocked(repo.findUserSettings).mockResolvedValue({ memory: { enabled: false } } as never);
    vi.mocked(repo.searchMemories).mockResolvedValue([
      { id: 'm1', title: null, summary: 'Likes brevity', details: null, distance: 0.2 },
    ]);

    const context = await memoryFor(db, 'user-1', 'q', { agentMemoryEnabled: true });

    expect(context).toContain('Likes brevity');
  });
});
