import { env, logger } from '@mera/config';
import { signInternalJwt } from '../../common/internalJwt';
import * as repository from './repository';

export interface PipelineJob {
  documentId: string;
  fileId: string;
  userId: string;
}

function errorPayload(error: unknown): { message: string; name: string } {
  return error instanceof Error
    ? { message: error.message, name: error.name }
    : { message: String(error), name: 'Error' };
}

async function callAsyncRouter(path: string, body: unknown): Promise<void> {
  const token = await signInternalJwt();
  const response = await fetch(`${env.internal.appUrl}/webapi/async/knowledge/${path}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
    body: JSON.stringify(body),
  });

  if (!response.ok) {
    const detail = await response.text().catch(() => '');
    throw new Error(`async router ${path} responded ${response.status}: ${detail.slice(0, 200)}`);
  }
}

/**
 * Creates a `chunking` task and hands the job to the HTTP async router, which
 * parses and chunks the file and then triggers embedding. The work happens in a
 * server-to-server request, so the upload response never waits on the pipeline.
 */
export async function triggerChunking(job: PipelineJob): Promise<string> {
  const taskId = await repository.createTask(job.userId, 'chunking', 'processing');
  await repository.setFileTasks(job.fileId, { chunkTaskId: taskId });

  try {
    await callAsyncRouter('chunk', { ...job, taskId });
  } catch (error) {
    logger.error({ err: error, ...job }, 'failed to start chunk task');
    await repository.updateTask(taskId, { status: 'error', error: errorPayload(error) });
    await repository.mergeDocumentMetadata(job.documentId, job.userId, {
      embeddingStatus: 'failed',
      embeddingError: 'Could not reach the internal async router',
    });
    throw error;
  }

  return taskId;
}

/** Same handoff for the embedding stage; normally called by the chunk endpoint. */
export async function triggerEmbedding(job: PipelineJob): Promise<string> {
  const taskId = await repository.createTask(job.userId, 'embedding', 'processing');
  await repository.setFileTasks(job.fileId, { embeddingTaskId: taskId });

  try {
    await callAsyncRouter('embed', { ...job, taskId });
  } catch (error) {
    logger.error({ err: error, ...job }, 'failed to start embedding task');
    await repository.updateTask(taskId, { status: 'error', error: errorPayload(error) });
    await repository.mergeDocumentMetadata(job.documentId, job.userId, {
      embeddingStatus: 'failed',
      embeddingError: 'Could not reach the internal async router',
    });
    throw error;
  }

  return taskId;
}
