import { boolean, pgTable, text } from 'drizzle-orm/pg-core';

import { createdAt, updatedAt } from './_helpers';
import { users } from './user';

/**
 * Database-backed runtime configuration edited from the admin console.
 * Secret values are stored encrypted; plain values are JSON-encoded text.
 */
export const systemSettings = pgTable('system_settings', {
  key: text('key').primaryKey(),
  value: text('value').notNull(),
  secret: boolean('secret').default(false).notNull(),
  updatedBy: text('updatedBy').references(() => users.id, { onDelete: 'set null' }),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
});

export type SystemSettingItem = typeof systemSettings.$inferSelect;
export type NewSystemSetting = typeof systemSettings.$inferInsert;
