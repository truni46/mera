import { pgTable, uuid, varchar, text, jsonb, timestamp } from 'drizzle-orm/pg-core';

export const messages = pgTable('messages', {
  id: uuid('id').primaryKey(),
  conversationId: uuid('conversationId').notNull(),
  role: varchar('role', { length: 50 }),
  content: text('content'),
  model: varchar('model', { length: 100 }),
  parentId: uuid('parentId'),
  createdAt: timestamp('createdAt', { withTimezone: true }),
  metadata: jsonb('metadata'),
});

export type MessageRow = typeof messages.$inferSelect;
