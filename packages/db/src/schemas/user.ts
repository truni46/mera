import { randomUUID } from 'node:crypto';
import { boolean, index, jsonb, pgTable, text, varchar } from 'drizzle-orm/pg-core';
import { createInsertSchema } from 'drizzle-zod';

import { timestamps, timestamptz } from './_helpers';

export const users = pgTable(
  'users',
  {
    id: text('id')
      .primaryKey()
      .$defaultFn(() => randomUUID()),
    email: text('email').unique(),
    normalizedEmail: text('normalizedEmail').unique(),
    emailVerified: boolean('emailVerified').default(false).notNull(),
    username: text('username').unique(),
    avatar: text('avatar'),
    phone: text('phone').unique(),
    firstName: text('firstName'),
    lastName: text('lastName'),
    fullName: text('fullName'),
    interests: varchar('interests', { length: 64 }).array(),
    preference: jsonb('preference').$type<Record<string, unknown>>(),
    onboarding: jsonb('onboarding').$type<Record<string, unknown>>(),
    lastActiveAt: timestamptz('lastActiveAt').notNull().defaultNow(),
    // Better Auth admin + two-factor fields
    role: text('role'),
    banned: boolean('banned').default(false),
    banReason: text('banReason'),
    banExpires: timestamptz('banExpires'),
    twoFactorEnabled: boolean('twoFactorEnabled').default(false),
    ...timestamps,
  },
  (t) => [
    index('users_email_idx').on(t.email),
    index('users_username_idx').on(t.username),
    index('users_created_at_idx').on(t.createdAt),
  ],
);

export const insertUserSchema = createInsertSchema(users);
export type UserItem = typeof users.$inferSelect;
export type NewUser = typeof users.$inferInsert;

/** One row per user (`id` mirrors `users.id`). */
export const userSettings = pgTable('user_settings', {
  id: text('id')
    .primaryKey()
    .references(() => users.id, { onDelete: 'cascade' }),
  tts: jsonb('tts').$type<Record<string, unknown>>(),
  hotkey: jsonb('hotkey').$type<Record<string, unknown>>(),
  keyVaults: text('keyVaults'),
  general: jsonb('general').$type<Record<string, unknown>>(),
  languageModel: jsonb('languageModel').$type<Record<string, unknown>>(),
  systemAgent: jsonb('systemAgent').$type<Record<string, unknown>>(),
  defaultAgent: jsonb('defaultAgent').$type<Record<string, unknown>>(),
  memory: jsonb('memory').$type<Record<string, unknown>>(),
  tool: jsonb('tool').$type<Record<string, unknown>>(),
  image: jsonb('image').$type<Record<string, unknown>>(),
  notification: jsonb('notification').$type<Record<string, unknown>>(),
});

export type UserSettingsItem = typeof userSettings.$inferSelect;
