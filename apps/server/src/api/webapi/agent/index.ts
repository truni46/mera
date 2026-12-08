import { Hono } from 'hono';
import { streamSSE } from 'hono/streaming';
import { z } from 'zod';
import { auth } from '../../../auth';
import { db } from '../../../db/client';
import { agentMessageSchema, type AgentEvent } from '../../../modules/agent-runtime';
import { runTurn, streamTurn } from '../../../services/agent';

const turnBody = z.object({
  input: z.string().min(1),
  history: z.array(agentMessageSchema).optional(),
  documentIds: z.array(z.string()).optional(),
});

/** Maps a runtime event to the SSE payload the client already consumes. */
function toFrame(event: AgentEvent): Record<string, unknown> {
  switch (event.type) {
    case 'text':
      return { chunk: event.text };
    case 'step':
      return { type: 'step', steps: event.steps };
    case 'reasoning':
      return { type: 'reasoning', text: event.text };
    case 'tool_call':
      return { type: 'tool_call', call: event.call };
    case 'tool_result':
      return { type: 'tool_result', call: event.call };
    case 'done':
      return {
        done: true,
        fullResponse: event.content,
        steps: event.steps,
        sources: event.sources ?? [],
      };
  }
}

/**
 * Agent run loop. `run` is a single JSON response, `stream` an SSE stream; both
 * live on the webapi surface. Agent configuration itself is on the tRPC router.
 */
export const agentWebapi = new Hono();

agentWebapi.post('/:agentId/run', async (c) => {
  const session = await auth.api.getSession({ headers: c.req.raw.headers });
  if (session === null) return c.json({ detail: 'Unauthorized' }, 401);

  const parsed = turnBody.safeParse(await c.req.json().catch(() => null));
  if (!parsed.success) return c.json({ detail: 'Invalid payload' }, 422);

  return c.json(await runTurn(db, c.req.param('agentId'), session.user.id, parsed.data));
});

agentWebapi.post('/:agentId/stream', async (c) => {
  const session = await auth.api.getSession({ headers: c.req.raw.headers });
  if (session === null) return c.json({ detail: 'Unauthorized' }, 401);

  const parsed = turnBody.safeParse(await c.req.json().catch(() => null));
  if (!parsed.success) return c.json({ detail: 'Invalid payload' }, 422);

  c.header('Cache-Control', 'no-cache');
  return streamSSE(c, async (stream) => {
    try {
      for await (const event of streamTurn(
        db,
        c.req.param('agentId'),
        session.user.id,
        parsed.data,
      )) {
        await stream.writeSSE({ data: JSON.stringify(toFrame(event)) });
      }
    } catch (error) {
      await stream.writeSSE({ data: JSON.stringify({ error: (error as Error).message }) });
    }
  });
});
