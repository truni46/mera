import { randomUUID } from 'node:crypto';
import { index, jsonb, pgTable, text } from 'drizzle-orm/pg-core';

import { timestamps, timestamptz } from './_helpers';
import { conversations } from './conversation';
import { users } from './user';

/** Lifecycle of a paused/resumable agent turn. */
export const AGENT_RUN_STATUSES = [
  'waiting_for_human',
  'completed',
  'failed',
  'expired',
] as const;

/** Paused agent turn waiting for an approval or human response. */
export const agentRuns = pgTable(
  'agent_runs',
  {
    id: text('id')
      .primaryKey()
      .$defaultFn(() => randomUUID()),
    userId: text('userId')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    conversationId: text('conversationId')
      .notNull()
      .references(() => conversations.id, { onDelete: 'cascade' }),
    agentId: text('agentId'),
    status: text('status', { enum: AGENT_RUN_STATUSES }).notNull().default('waiting_for_human'),
    state: jsonb('state').$type<Record<string, unknown>>().notNull(),
    pendingRequest: jsonb('pendingRequest').$type<Record<string, unknown>>(),
    expiresAt: timestamptz('expiresAt').notNull(),
    ...timestamps,
  },
  (t) => [
    index('agent_runs_user_conversation_idx').on(t.userId, t.conversationId),
    index('agent_runs_status_idx').on(t.status),
    index('agent_runs_expires_at_idx').on(t.expiresAt),
  ],
);

export type AgentRunItem = typeof agentRuns.$inferSelect;
export type NewAgentRun = typeof agentRuns.$inferInsert;
