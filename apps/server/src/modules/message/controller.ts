import type { Request, Response } from 'express';
import { ApiError } from '../../common/errors';
import { currentUser } from '../../common/deps';
import { pathParam } from '../../common/params';
import { streamChat } from './chat';
import { getHistory } from './service';
import { chatBody } from './types';

export async function history(req: Request, res: Response): Promise<void> {
  const messages = await getHistory(pathParam(req, 'conversationId'), currentUser(req).id);
  if (messages === null) {
    throw new ApiError(404, 'Conversation not found');
  }
  res.json(messages);
}

/** SSE chat completion; emits the event shape the web client already consumes. */
export async function chatCompletions(req: Request, res: Response): Promise<void> {
  const parsed = chatBody.safeParse(req.body ?? {});
  if (!parsed.success) {
    throw new ApiError(422, parsed.error.issues[0]?.message ?? 'Invalid payload');
  }

  res.writeHead(200, {
    'Content-Type': 'text/event-stream; charset=utf-8',
    'Cache-Control': 'no-cache',
    Connection: 'keep-alive',
  });

  try {
    for await (const event of streamChat(currentUser(req).id, {
      input: parsed.data.message,
      conversationId: parsed.data.conversationId ?? null,
      documentIds: parsed.data.documentIds,
    })) {
      res.write(`data: ${JSON.stringify(event)}\n\n`);
    }
  } catch (error) {
    res.write(`data: ${JSON.stringify({ error: (error as Error).message })}\n\n`);
  } finally {
    res.end();
  }
}
