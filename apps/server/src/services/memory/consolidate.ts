import {
  findMemoryById,
  insertMemory,
  insertMemoryOperation,
  searchMemories,
  updateMemoryById,
  type Database,
} from '@mera/db';

import { getEmbeddingClient } from '../../integrations/ai/embeddings';
import type { MemoryCandidate } from './extract';

/** Cosine similarity at or above which a candidate merges into an existing memory. */
const DEDUPE_SCORE = 0.9;
/** Below this confidence a new memory waits in the review queue instead of being recalled. */
const APPLY_CONFIDENCE = 0.6;

export interface ConsolidateResult {
  created: number;
  updated: number;
  pending: number;
  skipped: number;
}

async function embed(text: string): Promise<number[] | undefined> {
  const [vector] = await getEmbeddingClient().embed([text]);
  return vector;
}

/**
 * Folds extracted candidates into the memory base: a near-duplicate of an
 * existing memory updates it (unless the user locked it), anything else becomes
 * a new memory. Every change is written to the operations log, and a low-confidence
 * memory is left `captured` with a pending operation for review.
 */
export async function consolidateCandidates(
  db: Database,
  userId: string,
  candidates: MemoryCandidate[],
): Promise<ConsolidateResult> {
  const result: ConsolidateResult = { created: 0, updated: 0, pending: 0, skipped: 0 };

  for (const candidate of candidates) {
    const summary = candidate.summary.trim();
    if (summary === '') {
      result.skipped += 1;
      continue;
    }

    const summaryVector = await embed(summary);
    if (summaryVector === undefined) {
      result.skipped += 1;
      continue;
    }

    const details = candidate.details?.trim() ?? '';
    const detailsVector = details === '' ? null : ((await embed(details)) ?? null);
    const confidence = candidate.confidence ?? 1;
    const apply = confidence >= APPLY_CONFIDENCE;

    const [nearest] = await searchMemories(db, userId, summaryVector, { topK: 1 });
    const similarity = nearest === undefined ? 0 : 1 - nearest.distance;

    if (nearest !== undefined && similarity >= DEDUPE_SCORE) {
      const existing = await findMemoryById(db, nearest.id);
      if (existing === null || existing.userLocked) {
        result.skipped += 1;
        continue;
      }

      await updateMemoryById(db, existing.id, {
        title: candidate.title ?? existing.title,
        summary,
        summaryVector,
        details: details === '' ? existing.details : details,
        detailsVector: detailsVector ?? existing.detailsVector,
        memoryCategory: candidate.category ?? existing.memoryCategory,
        memoryType: candidate.type ?? existing.memoryType,
      });
      await insertMemoryOperation(db, {
        userId,
        op: 'update',
        actor: 'pipeline',
        targets: { memoryId: existing.id },
        before: { title: existing.title, summary: existing.summary },
        after: { title: candidate.title ?? existing.title, summary },
        confidence,
        gate: String(DEDUPE_SCORE),
        state: 'applied',
      });
      result.updated += 1;
      continue;
    }

    const memory = await insertMemory(db, {
      userId,
      title: candidate.title ?? null,
      summary,
      summaryVector,
      details: details === '' ? null : details,
      detailsVector,
      memoryCategory: candidate.category ?? null,
      memoryType: candidate.type ?? null,
      tags: candidate.tags ?? [],
      state: apply ? 'active' : 'captured',
      capturedAt: new Date(),
    });
    await insertMemoryOperation(db, {
      userId,
      op: 'create',
      actor: 'pipeline',
      targets: { memoryId: memory.id },
      after: { summary },
      confidence,
      gate: String(APPLY_CONFIDENCE),
      state: apply ? 'applied' : 'pending',
    });
    if (apply) result.created += 1;
    else result.pending += 1;
  }

  return result;
}
