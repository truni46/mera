import { Hono } from 'hono';
import { streamSSE } from 'hono/streaming';
import { z } from 'zod';
import { auth } from '../../../auth';
import { db } from '../../../db/client';
import { REASONING_EFFORTS } from '@mera/types';
import { isSelectableChatModel } from '../../../integrations/ai/models';
import { modelCatalog } from '../../../services/aiProvider';
import { streamChat } from '../../../services/chat/stream';

const chatBody = z.object({
  message: z.string().min(1),
  conversationId: z.string().nullable().optional(),
  documentIds: z.array(z.string()).optional(),
  provider: z.string().optional(),
  model: z.string().optional(),
  effort: z.enum(REASONING_EFFORTS).optional(),
  agentId: z.string().nullable().optional(),
  retry: z.boolean().optional(),
});

/**
 * SSE chat turn. Lives on the webapi surface because tRPC responses are single
 * JSON payloads; the generator in `services/chat/stream.ts` does the work and
 * each yielded event is written as one `data:` frame. The model catalog itself
 * is served by `GET /webapi/models`.
 */
export const chatWebapi = new Hono();

chatWebapi.post('/completions', async (c) => {
  const session = await auth.api.getSession({ headers: c.req.raw.headers });
  if (session === null) return c.json({ detail: 'Unauthorized' }, 401);

  const parsed = chatBody.safeParse(await c.req.json().catch(() => null));
  if (!parsed.success) {
    return c.json({ detail: parsed.error.issues[0]?.message ?? 'Invalid payload' }, 422);
  }

  const { provider, model } = parsed.data;
  if ((provider === undefined) !== (model === undefined)) {
    return c.json({ detail: 'provider and model must be sent together' }, 422);
  }
  if (provider !== undefined && model !== undefined) {
    const catalog = await modelCatalog(db, session.user.id);
    if (!isSelectableChatModel(catalog.providers, provider, model)) {
      return c.json({ detail: `Unsupported model: ${provider}/${model}` }, 422);
    }
  }

  c.header('Cache-Control', 'no-cache');
  return streamSSE(c, async (stream) => {
    try {
      for await (const event of streamChat(db, session.user.id, {
        input: parsed.data.message,
        conversationId: parsed.data.conversationId ?? null,
        documentIds: parsed.data.documentIds,
        ...(provider !== undefined && model !== undefined ? { model, provider } : {}),
        ...(parsed.data.effort === undefined ? {} : { effort: parsed.data.effort }),
        ...(parsed.data.agentId === undefined ? {} : { agentId: parsed.data.agentId }),
        ...(parsed.data.retry === undefined ? {} : { retry: parsed.data.retry }),
      })) {
        await stream.writeSSE({ data: JSON.stringify(event) });
      }
    } catch (error) {
      await stream.writeSSE({ data: JSON.stringify({ error: (error as Error).message }) });
    }
  });
});
