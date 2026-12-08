import { logger } from '@mera/config';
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

export async function createConversation(userId: string, title?: string): Promise<Conversation> {
  const created = await repository.create(userId, title);
  logger.info({ userId, conversationId: created.id }, 'created conversation');
  return created;
}

/** Drops `undefined` fields so a partial PATCH cannot blank the rest. */
export async function updateConversation(
  conversationId: string,
  userId: string,
  updates: ConversationUpdates,
): Promise<Conversation | null> {
  const defined: ConversationUpdates = {};
  if (updates.title !== undefined) defined.title = updates.title;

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
