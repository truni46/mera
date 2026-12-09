import { and, asc, desc, eq, lt } from 'drizzle-orm';
import type { Database } from '../client';
import { messages } from '../schemas';

export type MessageRow = typeof messages.$inferSelect;

export interface NewMessageInput {
  userId: string;
  conversationId: string;
  role: string;
  content: string;
  model?: string;
  metadata?: Record<string, unknown>;
  parentId?: string | null;
}

export async function listMessagesByConversation(
  db: Database,
  conversationId: string,
  limit: number,
  offset: number,
): Promise<MessageRow[]> {
  return db
    .select()
    .from(messages)
    .where(eq(messages.conversationId, conversationId))
    .orderBy(asc(messages.createdAt))
    .limit(limit)
    .offset(offset);
}

export interface MessagePageOptions {
  limit: number;
  /** Cursor: return rows created strictly before this instant. */
  before?: Date;
}

/** One page of messages, newest first, for cursor pagination. */
export async function pageMessagesByConversation(
  db: Database,
  conversationId: string,
  options: MessagePageOptions,
): Promise<MessageRow[]> {
  const conditions = [eq(messages.conversationId, conversationId)];
  if (options.before !== undefined) conditions.push(lt(messages.createdAt, options.before));

  return db
    .select()
    .from(messages)
    .where(and(...conditions))
    .orderBy(desc(messages.createdAt))
    .limit(options.limit);
}

/** Persists one turn of the conversation. */
export async function insertMessage(db: Database, input: NewMessageInput): Promise<MessageRow> {  const rows = await db
    .insert(messages)
    .values({
      userId: input.userId,
      conversationId: input.conversationId,
      role: input.role,
      content: input.content,
      model: input.model ?? null,
      metadata: input.metadata ?? {},
      parentId: input.parentId ?? null,
    })
    .returning();

  const row = rows[0];
  if (row === undefined) throw new Error('message insert returned no row');
  return row;
}
