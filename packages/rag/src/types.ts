export interface Chunk {
  index: number;
  text: string;
}

export interface ChunkOptions {
  /** Target chunk size in characters. */
  overlap: number;
  size: number;
}

/**
 * A chunk returned by the vector store before ranking. `distance` is the cosine
 * distance pgvector's `<=>` operator yields (0 is identical, 2 is opposite).
 */
export interface ChunkCandidate {
  chunkId: string;
  documentId: string;
  filename: string;
  pageIndex: number | null;
  text: string;
  distance: number;
}

/** A ranked chunk: `score` is cosine similarity, so higher means more relevant. */
export interface RetrievedChunk {
  chunkId: string;
  documentId: string;
  filename: string;
  pageIndex: number | null;
  score: number;
  text: string;
}

export interface RankOptions {
  /** Drop chunks below this cosine similarity. Defaults to 0. */
  minScore?: number;
  /** Keep at most this many chunks. */
  topK?: number;
}
