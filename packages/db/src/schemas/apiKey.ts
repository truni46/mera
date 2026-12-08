import { randomUUID } from 'node:crypto';
import { boolean, index, jsonb, pgTable, text, varchar } from 'drizzle-orm/pg-core';
import { createInsertSchema } from 'drizzle-zod';

import { timestamps, timestamptz } from './_helpers';
import { users } from './user';

/** API keys for the public REST surface (`/api/v1`). */
export const apiKeys = pgTable(
  'api_keys',
  {
    id: text('id')
      .primaryKey()
      .$defaultFn(() => randomUUID()),
    name: varchar('name', { length: 256 }).notNull(),
    key: varchar('key', { length: 256 }).notNull().unique(),
    keyHash: varchar('keyHash', { length: 128 }).unique(),
    enabled: boolean('enabled').default(true),
    /** NULL = full access (legacy); `['*']` = explicit full access. */
    scopes: jsonb('scopes').$type<string[]>(),
    expiresAt: timestamptz('expiresAt'),
    lastUsedAt: timestamptz('lastUsedAt'),
    userId: text('userId')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    ...timestamps,
  },
  (t) => [index('api_keys_user_id_idx').on(t.userId)],
);

export const insertApiKeySchema = createInsertSchema(apiKeys);
export type ApiKeyItem = typeof apiKeys.$inferSelect;
export type NewApiKeyItem = typeof apiKeys.$inferInsert;
