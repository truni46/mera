import { randomUUID } from 'node:crypto';
import { rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { basename, join } from 'node:path';
import { env, logger } from '@mera/config';
import {
  findFileById,
  insertChunks,
  insertEmbeddings,
  listChunkTexts,
  mergeDocumentMetadata,
  saveParsedContent,
  updateTask,
  type Database,
} from '@mera/db';
import { loadFile } from '@mera/file';
import { chunkText } from '@mera/rag';
import { getStorage } from '../../common/storage';
import { getEmbeddingClient } from '../../integrations/ai/embeddings';
import { triggerEmbedding } from './trigger';

/** A unit of work handed to the async router, tied to a pre-created `async_tasks` row. */
export interface JobInput {
  documentId: string;
  fileId: string;
  taskId: string;
  userId: string;
}

function errorPayload(error: unknown): { message: string; name: string } {
  return error instanceof Error
    ? { message: error.message, name: error.name }
    : { message: String(error), name: 'Error' };
}

function toBatches<T>(items: T[], batchSize: number): T[][] {
  const size = Math.max(1, Math.floor(batchSize));
  const batches: T[][] = [];
  for (let start = 0; start < items.length; start += size) {
    batches.push(items.slice(start, start + size));
  }
  return batches;
}

async function failTask(db: Database, input: JobInput, startedAt: number, error: unknown): Promise<void> {
  await updateTask(db, input.taskId, {
    status: 'error',
    error: errorPayload(error),
    duration: Date.now() - startedAt,
  });
  await mergeDocumentMetadata(db, input.documentId, input.userId, {
    embeddingStatus: 'failed',
    embeddingError: errorPayload(error).message,
  });
}

/**
 * Fetches the stored file, parses it (`@mera/file`) and chunks it (`@mera/rag`),
 * then triggers the embedding stage. Runs inside the HTTP async router, so the file
 * bytes come from object storage rather than the upload request.
 */
export async function runChunking(db: Database, input: JobInput): Promise<void> {
  const startedAt = Date.now();

  try {
    await mergeDocumentMetadata(db, input.documentId, input.userId, {
      embeddingStatus: 'processing',
    });

    const file = await findFileById(db, input.fileId, input.userId);
    if (file === null) throw new Error('File not found');
    if (file.size > env.uploads.maxParseSize) {
      throw new Error(`File exceeds the parse limit of ${env.uploads.maxParseSize} bytes`);
    }

    const buffer = await getStorage().get(file.url);
    // Keep the original name: the parser picks a loader from the extension.
    const target = join(tmpdir(), `mera-parse-${randomUUID()}-${basename(file.name)}`);
    await writeFile(target, buffer);
    const loaded = await loadFile(target).finally(() => rm(target, { force: true }));

    // `loadFile` reports a whole-file failure as error pages plus metadata.error, so
    // an empty "successful" parse is refused here instead of cached.
    const loadError = loaded.metadata.error;
    const allPagesFailed =
      loaded.pages.length > 0 && loaded.pages.every((page) => page.metadata.error);
    if (loadError !== undefined && (allPagesFailed || loaded.content.trim().length === 0)) {
      throw new Error(loadError);
    }

    await saveParsedContent(db, input.documentId, input.userId, {
      content: loaded.content,
      pages: loaded.pages,
      totalCharCount: loaded.totalCharCount,
      totalLineCount: loaded.totalLineCount,
    });

    const parts = chunkText(loaded.content, { size: env.chunk.size, overlap: env.chunk.overlap });
    if (parts.length === 0) throw new Error('No chunk found in this file.');

    await insertChunks(db, input.userId, input.documentId, parts);
    await mergeDocumentMetadata(db, input.documentId, input.userId, {
      chunkCount: parts.length,
    });

    await updateTask(db, input.taskId, { status: 'success', duration: Date.now() - startedAt });
  } catch (error) {
    await failTask(db, input, startedAt, error);
    throw error;
  }

  try {
    await triggerEmbedding(db, {
      documentId: input.documentId,
      fileId: input.fileId,
      userId: input.userId,
    });
  } catch (error) {
    // Chunking succeeded; the embedding trigger failure is already recorded on its own task.
    logger.error(
      { err: error, documentId: input.documentId },
      'failed to trigger embedding after chunking',
    );
  }
}

/** Embeds every chunk of the document, reading the texts back from `chunks`. */
export async function runEmbedding(db: Database, input: JobInput): Promise<void> {
  const startedAt = Date.now();

  try {
    const client = getEmbeddingClient();
    const stored = await listChunkTexts(db, input.documentId, input.userId);

    for (const batch of toBatches(stored, env.embedding.batchSize)) {
      const vectors = await client.embed(batch.map((row) => row.text ?? ''));
      await insertEmbeddings(
        db,
        input.userId,
        client.model,
        batch.map((row, index) => ({ chunkId: row.id, vector: vectors[index] ?? [] })),
      );
    }

    await mergeDocumentMetadata(db, input.documentId, input.userId, {
      embeddingStatus: 'completed',
    });
    await updateTask(db, input.taskId, { status: 'success', duration: Date.now() - startedAt });
  } catch (error) {
    await failTask(db, input, startedAt, error);
    throw error;
  }
}
