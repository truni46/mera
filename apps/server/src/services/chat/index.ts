import { logger } from '@mera/config';
import {
  deleteConversationById,
  findConversationById,
  insertConversation,
  listConversationsByUser,
  listMessagesByConversation,
  updateConversationById,
  type ConversationRow,
  type Database,
  type MessageRow,
} from '@mera/db';
import type { ChatMessage, ConversationSummary } from '@mera/types';

const DEFAULT_TITLE = 'New Conversation';
const HISTORY_LIMIT = 100;
const HISTORY_OFFSET = 0;

function toSummary(row: ConversationRow): ConversationSummary {
  return {
    id: row.id,
    title: row.title ?? '',
    userId: row.userId,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
    metadata: (row.metadata as Record<string, unknown> | null) ?? null,
  };
}

function toRole(role: string): ChatMessage['role'] {
  return role === 'user' || role === 'assistant' || role === 'system' ? role : 'assistant';
}

function toMessage(row: MessageRow): ChatMessage {
  return {
    id: row.id,
    role: toRole(row.role),
    content: row.content ?? '',
    createdAt: row.createdAt.toISOString(),
    model: row.model,
    parentId: row.parentId,
    metadata: (row.metadata as Record<string, unknown> | null) ?? null,
  };
}

export async function listConversations(
  db: Database,
  userId: string,
): Promise<ConversationSummary[]> {
  const rows = await listConversationsByUser(db, userId);
  return rows.map(toSummary);
}

export async function getConversation(
  db: Database,
  conversationId: string,
  userId: string,
): Promise<ConversationSummary | null> {
  const row = await findConversationById(db, conversationId, userId);
  return row === null ? null : toSummary(row);
}

export async function createConversation(
  db: Database,
  userId: string,
  title?: string,
): Promise<ConversationSummary> {
  const row = await insertConversation(db, userId, title);
  logger.info({ userId, conversationId: row.id }, 'created conversation');
  return toSummary(row);
}

/** A no-op update (no title) still resolves the conversation for the caller. */
export async function updateConversation(
  db: Database,
  conversationId: string,
  userId: string,
  title?: string,
): Promise<ConversationSummary | null> {
  if (title === undefined) return getConversation(db, conversationId, userId);

  const row = await updateConversationById(db, conversationId, userId, { title });
  return row === null ? null : toSummary(row);
}

export async function deleteConversation(
  db: Database,
  conversationId: string,
  userId: string,
): Promise<boolean> {
  return deleteConversationById(db, conversationId, userId);
}

/** History scoped to the owner; null when the conversation is not theirs. */
export async function getHistory(
  db: Database,
  conversationId: string,
  userId: string,
): Promise<ChatMessage[] | null> {
  const conversation = await findConversationById(db, conversationId, userId);
  if (conversation === null) return null;

  const rows = await listMessagesByConversation(db, conversationId, HISTORY_LIMIT, HISTORY_OFFSET);
  return rows.map(toMessage);
}
