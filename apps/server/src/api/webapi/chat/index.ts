import { Hono } from 'hono';
import { streamSSE } from 'hono/streaming';
import { z } from 'zod';
import { auth } from '../../../auth';
import { db } from '../../../db/client';
import { streamChat } from '../../../services/chat/stream';

const chatBody = z.object({
  message: z.string().min(1),
  conversationId: z.string().nullable().optional(),
  documentIds: z.array(z.string()).optional(),
});

/**
 * SSE chat turn. Lives on the webapi surface because tRPC responses are single
 * JSON payloads; the generator in `services/chat/stream.ts` does the work and
 * each yielded event is written as one `data:` frame.
 */
export const chatWebapi = new Hono();

chatWebapi.post('/completions', async (c) => {
  const session = await auth.api.getSession({ headers: c.req.raw.headers });
  if (session === null) return c.json({ detail: 'Unauthorized' }, 401);

  const parsed = chatBody.safeParse(await c.req.json().catch(() => null));
  if (!parsed.success) {
    return c.json({ detail: parsed.error.issues[0]?.message ?? 'Invalid payload' }, 422);
  }

  c.header('Cache-Control', 'no-cache');
  return streamSSE(c, async (stream) => {
    try {
      for await (const event of streamChat(db, session.user.id, {
        input: parsed.data.message,
        conversationId: parsed.data.conversationId ?? null,
        documentIds: parsed.data.documentIds,
      })) {
        await stream.writeSSE({ data: JSON.stringify(event) });
      }
    } catch (error) {
      await stream.writeSSE({ data: JSON.stringify({ error: (error as Error).message }) });
    }
  });
});
