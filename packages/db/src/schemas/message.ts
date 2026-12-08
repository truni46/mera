import { randomUUID } from 'node:crypto';
import type { AnyPgColumn } from 'drizzle-orm/pg-core';
import {
  boolean,
  index,
  jsonb,
  pgTable,
  primaryKey,
  text,
  uniqueIndex,
} from 'drizzle-orm/pg-core';

import { softDeleteColumns, timestamps, varchar255 } from './_helpers';
import { agents } from './agent';
import { files } from './file';
import { conversations } from './conversation';
import { users } from './user';

export const messages = pgTable(
  'messages',
  {
    id: text('id')
      .primaryKey()
      .$defaultFn(() => randomUUID()),
    role: varchar255('role').notNull(),
    content: text('content'),
    editorData: jsonb('editorData'),
    summary: text('summary'),
    reasoning: jsonb('reasoning'),
    search: jsonb('search'),
    metadata: jsonb('metadata').$type<Record<string, unknown>>(),
    /** Token usage + cost for this message (source of truth; not in `metadata`). */
    usage: jsonb('usage').$type<Record<string, unknown>>(),
    model: text('model'),
    provider: text('provider'),
    favorite: boolean('favorite').default(false),
    error: jsonb('error'),
    tools: jsonb('tools'),
    traceId: text('traceId'),
    observationId: text('observationId'),
    userId: text('userId')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    conversationId: text('conversationId')
      .notNull()
      .references(() => conversations.id, { onDelete: 'cascade' }),
    parentId: text('parentId').references((): AnyPgColumn => messages.id, { onDelete: 'set null' }),
    agentId: text('agentId').references(() => agents.id, { onDelete: 'cascade' }),
    /** Agent id, `"user"`, or null — no FK on purpose. */
    targetId: text('targetId'),
    ...softDeleteColumns(),
    ...timestamps,
  },
  (t) => [
    index('messages_conversation_id_idx').on(t.conversationId),
    index('messages_conversation_id_updated_at_idx').on(t.conversationId, t.updatedAt),
    index('messages_user_id_idx').on(t.userId),
    index('messages_parent_id_idx').on(t.parentId),
    index('messages_agent_id_idx').on(t.agentId),
  ],
);

/** One row per message carrying a tool/plugin call. */
export const messagePlugins = pgTable(
  'message_plugins',
  {
    id: text('id')
      .primaryKey()
      .references(() => messages.id, { onDelete: 'cascade' }),
    toolCallId: text('toolCallId'),
    type: text('type').default('default'),
    intervention: jsonb('intervention').$type<Record<string, unknown>>(),
    apiName: text('apiName'),
    arguments: text('arguments'),
    identifier: text('identifier'),
    state: jsonb('state').$type<Record<string, unknown>>(),
    error: jsonb('error'),
    userId: text('userId')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
  },
  (t) => [index('message_plugins_tool_call_id_idx').on(t.toolCallId)],
);

export const messagesFiles = pgTable(
  'messages_files',
  {
    fileId: text('fileId')
      .notNull()
      .references(() => files.id, { onDelete: 'cascade' }),
    messageId: text('messageId')
      .notNull()
      .references(() => messages.id, { onDelete: 'cascade' }),
    userId: text('userId')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
  },
  (t) => [
    primaryKey({ columns: [t.fileId, t.messageId] }),
    index('messages_files_message_id_idx').on(t.messageId),
  ],
);

export const messageTranslates = pgTable('message_translates', {
  id: text('id')
    .primaryKey()
    .references(() => messages.id, { onDelete: 'cascade' }),
  content: text('content'),
  from: text('from'),
  to: text('to'),
  userId: text('userId')
    .notNull()
    .references(() => users.id, { onDelete: 'cascade' }),
});

export type MessageItem = typeof messages.$inferSelect;
export type NewMessage = typeof messages.$inferInsert;
