import { describe, expect, it } from 'vitest';
import { cosineSimilarity, distanceToScore, rankCandidates } from '../index';
import type { ChunkCandidate } from '../index';

function candidate(overrides: Partial<ChunkCandidate> = {}): ChunkCandidate {
  return {
    chunkId: 'chunk-1',
    documentId: 'doc-1',
    filename: 'notes.md',
    pageIndex: null,
    text: 'text',
    distance: 0.5,
    ...overrides,
  };
}

describe('cosineSimilarity', () => {
  it('is 1 for identical vectors', () => {
    expect(cosineSimilarity([1, 2, 3], [1, 2, 3])).toBeCloseTo(1);
  });

  it('is 0 for orthogonal vectors', () => {
    expect(cosineSimilarity([1, 0], [0, 1])).toBeCloseTo(0);
  });

  it('is 0 when lengths differ or a vector is all zeroes', () => {
    expect(cosineSimilarity([1, 2], [1])).toBe(0);
    expect(cosineSimilarity([0, 0], [1, 2])).toBe(0);
    expect(cosineSimilarity([], [])).toBe(0);
  });
});

describe('distanceToScore', () => {
  it('flips cosine distance into similarity', () => {
    expect(distanceToScore(0)).toBe(1);
    expect(distanceToScore(1)).toBe(0);
  });
});

describe('rankCandidates', () => {
  it('sorts by similarity (lowest distance first)', () => {
    const ranked = rankCandidates([
      candidate({ chunkId: 'far', distance: 0.9 }),
      candidate({ chunkId: 'near', distance: 0.1 }),
    ]);

    expect(ranked.map((chunk) => chunk.chunkId)).toEqual(['near', 'far']);
    expect(ranked[0]?.score).toBeCloseTo(0.9);
  });

  it('drops chunks below minScore', () => {
    const ranked = rankCandidates(
      [candidate({ chunkId: 'weak', distance: 0.9 }), candidate({ chunkId: 'strong', distance: 0.2 })],
      { minScore: 0.5 },
    );

    expect(ranked.map((chunk) => chunk.chunkId)).toEqual(['strong']);
  });

  it('caps the result at topK after sorting', () => {
    const ranked = rankCandidates(
      [
        candidate({ chunkId: 'a', distance: 0.1 }),
        candidate({ chunkId: 'b', distance: 0.2 }),
        candidate({ chunkId: 'c', distance: 0.3 }),
      ],
      { topK: 2 },
    );

    expect(ranked.map((chunk) => chunk.chunkId)).toEqual(['a', 'b']);
  });
});
