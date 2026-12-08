import { asc, eq } from 'drizzle-orm';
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

/** Persists one turn of the conversation. */
export async function insertMessage(db: Database, input: NewMessageInput): Promise<MessageRow> {
  const rows = await db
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
