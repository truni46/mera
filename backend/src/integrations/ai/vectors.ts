import { API_PREFIX } from '@shared/endpoints';
import { logger } from '../../config/logger';
import { callPython } from './client';

/**
 * Vector cleanup after a document row is removed. Both calls are best-effort:
 * the Python provider swallows its own failures, and a stale vector must not
 * block deleting the document the user asked to remove.
 */
export async function forgetDocumentVectors(
  documentId: string,
  ownerId: string,
  token: string,
): Promise<void> {
  const [chunks, index] = await Promise.allSettled([
    callPython(`${API_PREFIX}/rag/documents/${ownerId}/${documentId}`, {
      method: 'DELETE',
      token,
    }),
    callPython(`${API_PREFIX}/rag/documents/${documentId}/index`, {
      method: 'DELETE',
      token,
    }),
  ]);

  for (const [label, outcome] of [
    ['chunks', chunks],
    ['index', index],
  ] as const) {
    if (outcome.status === 'rejected') {
      logger.error({ documentId, label, err: outcome.reason }, 'vector cleanup failed');
    }
  }
}
