import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('./repository', () => ({
  searchChunks: vi.fn(),
}));

vi.mock('../../integrations/ai/embeddings', () => ({
  getEmbeddingClient: vi.fn(),
}));

import { getEmbeddingClient } from '../../integrations/ai/embeddings';
import * as repository from './repository';
import { retrieveKnowledge } from './retrieval';

const mocked = vi.mocked(repository);
const embed = vi.fn<(texts: string[]) => Promise<number[][]>>();

beforeEach(() => {
  vi.resetAllMocks();
  vi.mocked(getEmbeddingClient).mockReturnValue({
    embed,
    model: 'test-model',
    dimensions: 3,
  });
});

describe('retrieveKnowledge', () => {
  it('returns nothing for a blank query without calling the model', async () => {
    expect(await retrieveKnowledge('user-1', '   ')).toEqual([]);
    expect(embed).not.toHaveBeenCalled();
  });

  it('embeds the query and ranks the nearest chunks', async () => {
    embed.mockResolvedValue([[0.1, 0.2, 0.3]]);
    mocked.searchChunks.mockResolvedValue([
      { chunkId: 'far', documentId: 'd1', filename: 'a.md', pageIndex: null, text: 'far', distance: 0.9 },
      { chunkId: 'near', documentId: 'd1', filename: 'a.md', pageIndex: 1, text: 'near', distance: 0.1 },
    ]);

    const chunks = await retrieveKnowledge('user-1', 'hello', { documentIds: ['d1'], topK: 5 });

    expect(embed).toHaveBeenCalledWith(['hello']);
    expect(mocked.searchChunks).toHaveBeenCalledWith('user-1', [0.1, 0.2, 0.3], {
      documentIds: ['d1'],
      topK: 5,
    });
    expect(chunks.map((chunk) => chunk.chunkId)).toEqual(['near', 'far']);
  });

  it('drops chunks below minScore', async () => {
    embed.mockResolvedValue([[1, 0, 0]]);
    mocked.searchChunks.mockResolvedValue([
      { chunkId: 'weak', documentId: 'd1', filename: 'a.md', pageIndex: null, text: 'weak', distance: 0.8 },
      { chunkId: 'strong', documentId: 'd1', filename: 'a.md', pageIndex: null, text: 'strong', distance: 0.2 },
    ]);

    const chunks = await retrieveKnowledge('user-1', 'hello', { minScore: 0.5 });

    expect(chunks.map((chunk) => chunk.chunkId)).toEqual(['strong']);
  });
});
