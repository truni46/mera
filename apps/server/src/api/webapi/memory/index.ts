import { Hono } from 'hono';
import { streamSSE } from 'hono/streaming';
import { z } from 'zod';
import { auth } from '../../../auth';
import { db } from '../../../db/client';
import { agentMessageSchema } from '../../../integrations/agent-runtime';
import { streamMemoryAgent } from '../../../services/memory';
import { agentEventFrame } from '../frame';

const chatBody = z.object({
  input: z.string().min(1),
  history: z.array(agentMessageSchema).optional(),
});

/**
 * Memory Agent chat. A conversation with the assistant about what it remembers,
 * streamed as SSE; the agent reads and edits memories through its tools.
 */
export const memoryWebapi = new Hono();

memoryWebapi.post('/chat', async (c) => {
  const session = await auth.api.getSession({ headers: c.req.raw.headers });
  if (session === null) return c.json({ detail: 'Unauthorized' }, 401);

  const parsed = chatBody.safeParse(await c.req.json().catch(() => null));
  if (!parsed.success) return c.json({ detail: 'Invalid payload' }, 422);

  c.header('Cache-Control', 'no-cache');
  return streamSSE(c, async (stream) => {
    try {
      for await (const event of streamMemoryAgent(db, session.user.id, parsed.data)) {
        const frame = agentEventFrame(event);
        if (frame !== undefined) await stream.writeSSE({ data: JSON.stringify(frame) });
      }
    } catch (error) {
      await stream.writeSSE({ data: JSON.stringify({ error: (error as Error).message }) });
    }
  });
});
