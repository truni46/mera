import { logger } from '../../config/logger';
import * as repository from './repository';
import type { Conversation, ConversationUpdates } from './types';

export async function listConversations(userId: string): Promise<Conversation[]> {
  return repository.listByUser(userId);
}

export async function getConversation(
  conversationId: string,
  userId: string,
): Promise<Conversation | null> {
  return repository.findById(conversationId, userId);
}

export async function createConversation(
  userId: string,
  title?: string,
  projectId?: string,
): Promise<Conversation> {
  const created = await repository.create(userId, title, projectId);
  logger.info({ userId, conversationId: created.id }, 'created conversation');
  return created;
}

/**
 * Drops `undefined` fields so a partial PATCH does not blank out the rest.
 * Python also drops explicit `null`, so a conversation cannot be detached from
 * its project through this endpoint yet.
 */
export async function updateConversation(
  conversationId: string,
  userId: string,
  updates: ConversationUpdates,
): Promise<Conversation | null> {
  const defined: ConversationUpdates = {};
  if (updates.title !== undefined) defined.title = updates.title;
  if (updates.projectId !== undefined) defined.projectId = updates.projectId;

  if (Object.keys(defined).length === 0) {
    return repository.findById(conversationId, userId);
  }
  return repository.update(conversationId, userId, defined);
}

export async function deleteConversation(conversationId: string, userId: string): Promise<boolean> {
  return repository.remove(conversationId, userId);
}

/** Used by the message module to scope history reads to the owner. */
export async function ownsConversation(conversationId: string, userId: string): Promise<boolean> {
  return (await repository.findById(conversationId, userId)) !== null;
}
