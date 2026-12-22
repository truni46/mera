import { and, desc, eq, lt } from 'drizzle-orm';
import type { Database } from '../client';
import { conversations, messages } from '../schemas';

export type ConversationRow = typeof conversations.$inferSelect;

/** Fields a partial update may change. */
export interface ConversationUpdates {
  title?: string;
  agentId?: string | null;
  historySummary?: string | null;
}

export async function insertConversation(
  db: Database,
  userId: string,
  title?: string,
): Promise<ConversationRow> {
  const rows = await db
    .insert(conversations)
    .values({ userId, title: title ?? 'New Conversation', metadata: {} })
    .returning();

  const row = rows[0];
  if (row === undefined) throw new Error('conversation insert returned no row');
  return row;
}

export async function listConversationsByUser(
  db: Database,
  userId: string,
): Promise<ConversationRow[]> {
  return db
    .select()
    .from(conversations)
    .where(eq(conversations.userId, userId))
    .orderBy(desc(conversations.updatedAt));
}

export interface ConversationPageOptions {
  limit: number;
  /** Cursor: return rows updated strictly before this instant. */
  before?: Date;
}

/** One page of conversations, newest first, for cursor pagination. */
export async function pageConversationsByUser(
  db: Database,
  userId: string,
  options: ConversationPageOptions,
): Promise<ConversationRow[]> {
  const conditions = [eq(conversations.userId, userId)];
  if (options.before !== undefined) conditions.push(lt(conversations.updatedAt, options.before));

  return db
    .select()
    .from(conversations)
    .where(and(...conditions))
    .orderBy(desc(conversations.updatedAt))
    .limit(options.limit);
}

export async function findConversationById(
  db: Database,
  id: string,
  userId: string,
): Promise<ConversationRow | null> {
  const rows = await db
    .select()
    .from(conversations)
    .where(and(eq(conversations.id, id), eq(conversations.userId, userId)))
    .limit(1);
  return rows[0] ?? null;
}

export async function updateConversationById(
  db: Database,
  id: string,
  userId: string,
  updates: ConversationUpdates,
): Promise<ConversationRow | null> {
  const rows = await db
    .update(conversations)
    .set({ ...updates, updatedAt: new Date() })
    .where(and(eq(conversations.id, id), eq(conversations.userId, userId)))
    .returning();
  return rows[0] ?? null;
}

/** Deletes the conversation's messages first, then the conversation. */
export async function deleteConversationById(
  db: Database,
  id: string,
  userId: string,
): Promise<boolean> {
  const owned = await db
    .select({ id: conversations.id })
    .from(conversations)
    .where(and(eq(conversations.id, id), eq(conversations.userId, userId)))
    .limit(1);
  if (owned[0] === undefined) return false;

  await db.delete(messages).where(eq(messages.conversationId, id));
  const deleted = await db
    .delete(conversations)
    .where(and(eq(conversations.id, id), eq(conversations.userId, userId)))
    .returning({ id: conversations.id });

  return deleted.length > 0;
}
