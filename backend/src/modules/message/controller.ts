import type { Request, Response } from 'express';
import { ApiError } from '../../common/errors';
import { currentUser } from '../../common/deps';
import { pathParam } from '../../common/params';
import { getHistory } from './service';

export async function history(req: Request, res: Response): Promise<void> {
  const messages = await getHistory(pathParam(req, 'conversationId'), currentUser(req).id);
  if (messages === null) {
    throw new ApiError(404, 'Conversation not found');
  }
  res.json(messages);
}
