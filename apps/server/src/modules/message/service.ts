import { ownsConversation } from '../conversation/service';
import * as repository from './repository';
import type { Message } from './types';

/**
 * Returns `null` when the conversation does not exist or belongs to someone
 * else. The Python service skipped the ownership check entirely, which let any
 * authenticated user read any conversation by id.
 */
export async function getHistory(
  conversationId: string,
  userId: string,
): Promise<Message[] | null> {
  if (!(await ownsConversation(conversationId, userId))) return null;
  return repository.listByConversation(conversationId);
}
