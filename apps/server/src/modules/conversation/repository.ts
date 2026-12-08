import { randomUUID } from 'node:crypto';
import { and, desc, eq } from 'drizzle-orm';
import { db } from '../../db/client';
import { messages } from '../message/model';
import { conversations } from './model';
import type { ConversationRow } from './model';
import type { Conversation, ConversationUpdates } from './types';

function toWire(row: ConversationRow): Conversation {
  return {
    id: row.id,
    title: row.title ?? '',
    projectId: row.projectId,
    userId: row.userId,
    createdAt: row.createdAt === null ? null : row.createdAt.toISOString(),
    updatedAt: row.updatedAt === null ? null : row.updatedAt.toISOString(),
    metadata: (row.metadata as Record<string, unknown> | null) ?? null,
  };
}

export async function create(
  userId: string,
  title?: string,
  projectId?: string,
): Promise<Conversation> {
  const now = new Date();
  const rows = await db
    .insert(conversations)
    .values({
      id: randomUUID(),
      userId,
      projectId: projectId ?? null,
      title: title ?? 'New Conversation',
      metadata: {},
      createdAt: now,
      updatedAt: now,
    })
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

/** Removes the conversation and its messages, in that order, like Python does. */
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
