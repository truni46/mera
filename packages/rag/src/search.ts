import type { ChunkCandidate, RankOptions, RetrievedChunk } from './types';

/** Cosine similarity of two equal-length vectors, in [-1, 1]; 0 on a degenerate input. */
export function cosineSimilarity(a: number[], b: number[]): number {
  if (a.length !== b.length || a.length === 0) return 0;

  let dot = 0;
  let normA = 0;
  let normB = 0;
  for (let i = 0; i < a.length; i += 1) {
    dot += a[i]! * b[i]!;
    normA += a[i]! * a[i]!;
    normB += b[i]! * b[i]!;
  }

  if (normA === 0 || normB === 0) return 0;
  return dot / (Math.sqrt(normA) * Math.sqrt(normB));
}

/** pgvector's `<=>` returns cosine distance (1 - similarity); flip it back. */
export function distanceToScore(distance: number): number {
  return 1 - distance;
}

/**
 * Turns raw vector-store matches into ranked chunks: converts the cosine
 * distance to a similarity score, drops weak matches, sorts by score, and caps
 * the count. Ties keep their input order.
 */
export function rankCandidates(candidates: ChunkCandidate[], options: RankOptions = {}): RetrievedChunk[] {
  const minScore = options.minScore ?? 0;

  const ranked = candidates
    .map((candidate) => ({
      chunkId: candidate.chunkId,
      documentId: candidate.documentId,
      filename: candidate.filename,
      pageIndex: candidate.pageIndex,
      text: candidate.text,
      score: distanceToScore(candidate.distance),
    }))
    .filter((chunk) => chunk.score >= minScore)
    .sort((a, b) => b.score - a.score);

  return options.topK === undefined ? ranked : ranked.slice(0, options.topK);
}
