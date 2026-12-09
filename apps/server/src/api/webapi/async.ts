import { Hono } from 'hono';
import { z } from 'zod';
import { db } from '../../db/client';
import { verifyInternalJwt } from '../../common/internalJwt';
import { runChunking, runEmbedding } from '../../services/knowledge/pipeline';
import { runMemoryExtraction } from '../../services/memory/pipeline';

const jobSchema = z.object({
  documentId: z.string(),
  fileId: z.string(),
  taskId: z.string(),
  userId: z.string(),
});

const memoryJobSchema = z.object({
  conversationId: z.string(),
  taskId: z.string(),
  userId: z.string(),
});

/**
 * Internal async router, the Mera analog of LobeHub's `/trpc/async`. The upload
 * handler calls it server-to-server (see `services/knowledge/trigger.ts`) so parsing
 * and embedding run outside the request that created them. Guarded by a shared token.
 */
export const asyncApi = new Hono();

asyncApi.use('*', async (c, next) => {
  const header = c.req.header('authorization') ?? '';
  const token = header.startsWith('Bearer ') ? header.slice('Bearer '.length) : '';
  if (token.length === 0 || !(await verifyInternalJwt(token))) {
    return c.json({ detail: 'Unauthorized' }, 401);
  }
  await next();
});

asyncApi.post('/knowledge/chunk', async (c) => {
  const parsed = jobSchema.safeParse(await c.req.json().catch(() => null));
  if (!parsed.success) return c.json({ detail: 'Invalid payload' }, 422);

  try {
    await runChunking(db, parsed.data);
    return c.json({ success: true });
  } catch (error) {
    return c.json({ success: false, message: error instanceof Error ? error.message : String(error) });
  }
});

asyncApi.post('/knowledge/embed', async (c) => {
  const parsed = jobSchema.safeParse(await c.req.json().catch(() => null));
  if (!parsed.success) return c.json({ detail: 'Invalid payload' }, 422);

  try {
    await runEmbedding(db, parsed.data);
    return c.json({ success: true });
  } catch (error) {
    return c.json({ success: false, message: error instanceof Error ? error.message : String(error) });
  }
});

asyncApi.post('/memory/extract', async (c) => {
  const parsed = memoryJobSchema.safeParse(await c.req.json().catch(() => null));
  if (!parsed.success) return c.json({ detail: 'Invalid payload' }, 422);

  try {
    const result = await runMemoryExtraction(db, parsed.data);
    return c.json({ success: true, ...result });
  } catch (error) {
    return c.json({ success: false, message: error instanceof Error ? error.message : String(error) });
  }
});
