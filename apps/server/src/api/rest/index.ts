import { createRestApp, type PublicConversation } from '@mera/openapi';
import type { ConversationSummary } from '@mera/types';
import { db } from '../../db/client';
import { checkDatabase } from '../../modules/system/service';
import { resolveApiKey as resolveKey } from '../../services/apiKey';
import {
  getConversation as getConversationService,
  pageConversations,
  pageMessages,
} from '../../services/chat';

function toPublicConversation(conversation: ConversationSummary): PublicConversation {
  return {
    id: conversation.id,
    title: conversation.title,
    createdAt: conversation.createdAt ?? '',
    updatedAt: conversation.updatedAt ?? '',
  };
}

/**
 * Public REST `/api/v1`. The app lives in `@mera/openapi`; here it is wired to
 * the host's database and services so the package stays free of DB access.
 */
export const restApp = createRestApp({
  checkDatabase,
  resolveApiKey: (rawKey) => resolveKey(db, rawKey),

  listConversations: async (userId, page) => {
    const result = await pageConversations(db, userId, page);
    return { items: result.items.map(toPublicConversation), nextCursor: result.nextCursor };
  },

  getConversation: async (userId, id) => {
    const conversation = await getConversationService(db, id, userId);
    return conversation === null ? null : toPublicConversation(conversation);
  },

  listMessages: async (userId, conversationId, page) => {
    const result = await pageMessages(db, userId, conversationId, page);
    if (result === null) return null;
    return {
      items: result.items.map((message) => ({
        id: message.id ?? '',
        role: message.role,
        content: message.content,
        createdAt: message.createdAt ?? '',
      })),
      nextCursor: result.nextCursor,
    };
  },
});
