import { pgTable, uuid, varchar, jsonb, timestamp } from 'drizzle-orm/pg-core';

export const conversations = pgTable('conversations', {
  id: uuid('id').primaryKey(),
  projectId: uuid('projectId'),
  userId: uuid('userId').notNull(),
  title: varchar('title', { length: 255 }),
  createdAt: timestamp('createdAt', { withTimezone: true }),
  updatedAt: timestamp('updatedAt', { withTimezone: true }),
  metadata: jsonb('metadata'),
});

export type ConversationRow = typeof conversations.$inferSelect;
