import { logger } from '@mera/config';
import {
  deleteConversationById,
  findConversationById,
  insertConversation,
  listConversationsByUser,
  listMessagesByConversation,
  pageConversationsByUser,
  pageMessagesByConversation,
  updateConversationById,
  type ConversationRow,
  type Database,
  type MessageRow,
} from '@mera/db';
import type { AssistantActivity, ChatMessage, ConversationSummary } from '@mera/types';

const DEFAULT_TITLE = 'New Conversation';
const HISTORY_LIMIT = 100;
const HISTORY_OFFSET = 0;

function toSummary(row: ConversationRow): ConversationSummary {
  return {
    id: row.id,
    title: row.title ?? '',
    agentId: row.agentId,
    userId: row.userId,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
    metadata: (row.metadata as Record<string, unknown> | null) ?? null,
  };
}

function toRole(role: string): ChatMessage['role'] {
  return role === 'user' || role === 'assistant' || role === 'system' ? role : 'assistant';
}

function metadataActivities(metadata: Record<string, unknown>): AssistantActivity[] | undefined {
  const value = metadata.activities;
  return Array.isArray(value) ? (value as AssistantActivity[]) : undefined;
}

function toMessage(row: MessageRow): ChatMessage {
  const metadata = (row.metadata as Record<string, unknown> | null) ?? null;
  const thinking =
    metadata !== null && typeof metadata.thinking === 'string' && metadata.thinking !== ''
      ? metadata.thinking
      : undefined;
  const thinkingDuration =
    metadata !== null &&
    typeof metadata.thinkingDuration === 'number' &&
    Number.isFinite(metadata.thinkingDuration)
      ? metadata.thinkingDuration
      : undefined;
  const activities = metadata === null ? undefined : metadataActivities(metadata);
  return {
    id: row.id,
    role: toRole(row.role),
    content: row.content ?? '',
    createdAt: row.createdAt.toISOString(),
    model: row.model,
    parentId: row.parentId,
    metadata,
    ...(thinking === undefined ? {} : { thinking }),
    ...(thinkingDuration === undefined ? {} : { thinkingDuration }),
    ...(activities === undefined ? {} : { activities }),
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

/** A page of results for the public REST surface. */
export interface CursorPage<T> {
  items: T[];
  nextCursor: string | null;
}

export interface PageParams {
  limit?: number;
  cursor?: string;
}

const PAGE_DEFAULT = 50;
const PAGE_MAX = 200;

function pageLimit(requested: number | undefined): number {
  if (requested === undefined || Number.isNaN(requested)) return PAGE_DEFAULT;
  return Math.min(Math.max(1, Math.trunc(requested)), PAGE_MAX);
}

function cursorDate(cursor: string | undefined): Date | undefined {
  if (cursor === undefined || cursor === '') return undefined;
  const date = new Date(cursor);
  return Number.isNaN(date.getTime()) ? undefined : date;
}

/** Cursor-paginated conversations, newest first. */
export async function pageConversations(
  db: Database,
  userId: string,
  params: PageParams,
): Promise<CursorPage<ConversationSummary>> {
  const limit = pageLimit(params.limit);
  const rows = await pageConversationsByUser(db, userId, {
    limit: limit + 1,
    ...(cursorDate(params.cursor) === undefined ? {} : { before: cursorDate(params.cursor) }),
  });

  const hasMore = rows.length > limit;
  const page = hasMore ? rows.slice(0, limit) : rows;
  const last = page.at(-1);
  return {
    items: page.map(toSummary),
    nextCursor: hasMore && last !== undefined ? last.updatedAt.toISOString() : null,
  };
}

/** Cursor-paginated messages of a conversation, newest first; null when not owned. */
export async function pageMessages(
  db: Database,
  userId: string,
  conversationId: string,
  params: PageParams,
): Promise<CursorPage<ChatMessage> | null> {
  const conversation = await findConversationById(db, conversationId, userId);
  if (conversation === null) return null;

  const limit = pageLimit(params.limit);
  const rows = await pageMessagesByConversation(db, conversationId, {
    limit: limit + 1,
    ...(cursorDate(params.cursor) === undefined ? {} : { before: cursorDate(params.cursor) }),
  });

  const hasMore = rows.length > limit;
  const page = hasMore ? rows.slice(0, limit) : rows;
  const last = page.at(-1);
  return {
    items: page.map(toMessage),
    nextCursor: hasMore && last !== undefined ? last.createdAt.toISOString() : null,
  };
}
