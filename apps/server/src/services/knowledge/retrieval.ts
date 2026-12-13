import { logger } from '@mera/config';
import { searchChunks, type Database } from '@mera/db';
import { rankCandidates, type RetrievedChunk } from '@mera/rag';
import { getEmbeddingClient } from '../../integrations/ai/embeddings';

const DEFAULT_TOP_K = 6;

export interface RetrieveOptions {
  /** Restrict the search to these documents; omit to search everything the user owns. */
  documentIds?: string[];
  /** Drop chunks below this cosine similarity. */
  minScore?: number;
  topK?: number;
}

/**
 * Semantic search over the user's embedded chunks. Embeds the query with the
 * configured model (`@mera/model-runtime`), reads the nearest rows from pgvector, then ranks
 * and trims them (`@mera/rag`). A blank query or an empty index yields no chunks.
 */
export async function retrieveKnowledge(
  db: Database,
  userId: string,
  query: string,
  options: RetrieveOptions = {},
): Promise<RetrievedChunk[]> {
  const text = query.trim();
  if (text === '') return [];

  const client = getEmbeddingClient();
  const vectors = await client.embed([text]);
  const vector = vectors[0];
  if (vector === undefined || vector.length === 0) return [];

  const topK = options.topK ?? DEFAULT_TOP_K;
  const candidates = await searchChunks(db, userId, vector, {
    documentIds: options.documentIds,
    topK,
  });

  const ranked = rankCandidates(candidates, { minScore: options.minScore, topK });
  logger.info({ userId, hits: ranked.length }, 'knowledge retrieval finished');
  return ranked;
}
