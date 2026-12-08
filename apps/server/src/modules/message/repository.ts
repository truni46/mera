import { asc, eq } from 'drizzle-orm';
import { db } from '../../db/client';
import { messages } from './model';
import type { MessageRow } from './model';
import { HISTORY_LIMIT, HISTORY_OFFSET, type Message } from './types';

function toWire(row: MessageRow): Message {
  return {
    id: row.id,
    conversationId: row.conversationId,
    role: row.role,
    content: row.content,
    model: row.model,
    parentId: row.parentId,
    createdAt: row.createdAt === null ? null : row.createdAt.toISOString(),
    metadata: (row.metadata as Record<string, unknown> | null) ?? null,
  };
}

export async function listByConversation(
  conversationId: string,
  limit: number = HISTORY_LIMIT,
  offset: number = HISTORY_OFFSET,
): Promise<Message[]> {
  const rows = await db
    .select()
    .from(messages)
    .where(eq(messages.conversationId, conversationId))
    .orderBy(asc(messages.createdAt))
    .limit(limit)
    .offset(offset);

  return rows.map(toWire);
}
