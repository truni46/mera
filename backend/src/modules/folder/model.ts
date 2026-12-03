import { pgTable, timestamp, uuid, varchar } from 'drizzle-orm/pg-core';

export const folders = pgTable('folders', {
  id: uuid('id').primaryKey(),
  userId: uuid('userId').notNull(),
  parentId: uuid('parentId'),
  name: varchar('name', { length: 255 }),
  createdAt: timestamp('createdAt', { withTimezone: true }),
  updatedAt: timestamp('updatedAt', { withTimezone: true }),
});

export type FolderRow = typeof folders.$inferSelect;
