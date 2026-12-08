import { index, integer, jsonb, pgTable, text, uuid } from 'drizzle-orm/pg-core';

import { timestamps } from './_helpers';
import { users } from './user';

/** Background job (parse / chunk / embed, etc). */
export const asyncTasks = pgTable(
  'async_tasks',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    type: text('type'),
    status: text('status'),
    error: jsonb('error'),
    inferenceId: text('inferenceId'),
    duration: integer('duration'),
    parentId: uuid('parentId'),
    metadata: jsonb('metadata').$type<Record<string, unknown>>().notNull().default({}),
    userId: text('userId')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    ...timestamps,
  },
  (t) => [
    index('async_tasks_user_id_idx').on(t.userId),
    index('async_tasks_type_status_idx').on(t.type, t.status),
  ],
);

export type AsyncTaskItem = typeof asyncTasks.$inferSelect;
export type NewAsyncTaskItem = typeof asyncTasks.$inferInsert;
