import type { Request, Response } from 'express';
import { ApiError } from '../../common/errors';
import { currentUser } from '../../common/deps';
import { pathParam } from '../../common/params';
import { createBody, updateBody } from './types';
import {
  createConversation,
  deleteConversation,
  getConversation,
  listConversations,
  updateConversation,
} from './service';

export async function list(req: Request, res: Response): Promise<void> {
  res.json(await listConversations(currentUser(req).id));
}

export async function create(req: Request, res: Response): Promise<void> {
  const parsed = createBody.safeParse(req.body ?? {});
  if (!parsed.success) {
    throw new ApiError(422, parsed.error.issues[0]?.message ?? 'Invalid payload');
  }

  const created = await createConversation(
    currentUser(req).id,
    parsed.data.title,
    parsed.data.projectId,
  );
  res.status(201).json(created);
}

export async function getOne(req: Request, res: Response): Promise<void> {
  const conversation = await getConversation(pathParam(req, 'conversationId'), currentUser(req).id);
  if (conversation === null) {
    throw new ApiError(404, 'Conversation not found');
  }
  res.json(conversation);
}

export async function patch(req: Request, res: Response): Promise<void> {
  const parsed = updateBody.safeParse(req.body ?? {});
  if (!parsed.success) {
    throw new ApiError(422, parsed.error.issues[0]?.message ?? 'Invalid payload');
  }

  const updated = await updateConversation(
    pathParam(req, 'conversationId'),
    currentUser(req).id,
    parsed.data,
  );
  if (updated === null) {
    throw new ApiError(404, 'Conversation not found');
  }
  res.json(updated);
}

export async function remove(req: Request, res: Response): Promise<void> {
  const deleted = await deleteConversation(pathParam(req, 'conversationId'), currentUser(req).id);
  if (!deleted) {
    throw new ApiError(404, 'Conversation not found');
  }
  res.status(204).end();
}
