import { randomUUID } from 'node:crypto';
import {
  bigint,
  boolean,
  index,
  jsonb,
  pgTable,
  primaryKey,
  text,
} from 'drizzle-orm/pg-core';
import { createInsertSchema } from 'drizzle-zod';
import { z } from 'zod';

import { amountNumeric, createdAt, softDeleteColumns, timestamps, timestamptz } from './_helpers';
import { agents } from './agent';
import { documents } from './file';
import { users } from './user';

export const CONVERSATION_STATUS = [
  'active',
  'running',
  'waitingForHuman',
  'scheduled',
  'failed',
  'completed',
  'archived',
  'unread',
] as const;
export const CONVERSATION_MODE = ['temp', 'test', 'default'] as const;
export const CONVERSATION_TRIGGER = ['cron', 'chat', 'api', 'eval', 'share'] as const;

/** A conversation thread with an agent (LobeHub's `topic`, agent-native). */
export const conversations = pgTable(
  'conversations',
  {
    id: text('id')
      .primaryKey()
      .$defaultFn(() => randomUUID()),
    title: text('title'),
    favorite: boolean('favorite').default(false),
    agentId: text('agentId').references(() => agents.id, { onDelete: 'cascade' }),
    userId: text('userId')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    description: text('description'),
    historySummary: text('historySummary'),
    metadata: jsonb('metadata').$type<Record<string, unknown>>(),
    trigger: text('trigger', { enum: CONVERSATION_TRIGGER }),
    mode: text('mode', { enum: CONVERSATION_MODE }),
    status: text('status', { enum: CONVERSATION_STATUS }),
    completedAt: timestamptz('completedAt'),
    model: text('model'),
    provider: text('provider'),
    // Usage & cost roll-up. Bigint because a long conversation re-sends its
    // context every turn and passes the int4 range.
    totalCost: amountNumeric('totalCost'),
    totalInputTokens: bigint('totalInputTokens', { mode: 'number' }),
    totalOutputTokens: bigint('totalOutputTokens', { mode: 'number' }),
    totalTokens: bigint('totalTokens', { mode: 'number' }),
    cost: jsonb('cost').$type<Record<string, unknown>>(),
    usage: jsonb('usage').$type<Record<string, unknown>>(),
    ...softDeleteColumns(),
    ...timestamps,
  },
  (t) => [
    index('conversations_user_id_idx').on(t.userId),
    index('conversations_agent_id_idx').on(t.agentId),
    index('conversations_status_idx').on(t.status),
  ],
);

export const conversationDocuments = pgTable(
  'conversation_documents',
  {
    conversationId: text('conversationId')
      .notNull()
      .references(() => conversations.id, { onDelete: 'cascade' }),
    documentId: text('documentId')
      .notNull()
      .references(() => documents.id, { onDelete: 'cascade' }),
    userId: text('userId')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    createdAt: createdAt(),
  },
  (t) => [
    primaryKey({ columns: [t.conversationId, t.documentId] }),
    index('conversation_documents_user_id_idx').on(t.userId),
  ],
);

export const insertConversationSchema = createInsertSchema(conversations, {
  status: z.enum(CONVERSATION_STATUS).nullish(),
});

export type ConversationItem = typeof conversations.$inferSelect;
export type NewConversation = typeof conversations.$inferInsert;
