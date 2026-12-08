import { and, desc, eq } from 'drizzle-orm';
import { conversations, messages } from '@mera/db';
import { db } from '../../db/client';
import type { Conversation, ConversationUpdates } from './types';

function toWire(row: typeof conversations.$inferSelect): Conversation {
  return {
    id: row.id,
    title: row.title ?? '',
    userId: row.userId,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
    metadata: (row.metadata as Record<string, unknown> | null) ?? null,
  };
}

export async function create(userId: string, title?: string): Promise<Conversation> {
  const rows = await db
    .insert(conversations)
    .values({ userId, title: title ?? 'New Conversation', metadata: {} })
    .returning();

  const row = rows[0];
  if (row === undefined) throw new Error('conversation insert returned no row');
  return toWire(row);
}

export async function listByUser(userId: string): Promise<Conversation[]> {
  const rows = await db
    .select()
    .from(conversations)
    .where(eq(conversations.userId, userId))
    .orderBy(desc(conversations.updatedAt));
  return rows.map(toWire);
}

export async function findById(id: string, userId: string): Promise<Conversation | null> {
  const rows = await db
    .select()
    .from(conversations)
    .where(and(eq(conversations.id, id), eq(conversations.userId, userId)))
    .limit(1);
  const row = rows[0];
  return row === undefined ? null : toWire(row);
}

export async function update(
  id: string,
  userId: string,
  updates: ConversationUpdates,
): Promise<Conversation | null> {
  const rows = await db
    .update(conversations)
    .set({ ...updates, updatedAt: new Date() })
    .where(and(eq(conversations.id, id), eq(conversations.userId, userId)))
    .returning();

  const row = rows[0];
  return row === undefined ? null : toWire(row);
}

/** Deletes the conversation's messages first, then the conversation. */
export async function remove(id: string, userId: string): Promise<boolean> {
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
