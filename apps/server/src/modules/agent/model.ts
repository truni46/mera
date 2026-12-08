import { integer, jsonb, pgTable, text, timestamp, uuid, varchar } from 'drizzle-orm/pg-core';

/**
 * Shaped after LibreChat's `agent` document, trimmed to what a single-agent
 * runtime needs. Subagent, skill and marketplace fields are intentionally
 * absent until multi-agent lands.
 */
export const agents = pgTable('agents', {
  id: uuid('id').primaryKey().defaultRandom(),
  authorId: uuid('authorId').notNull(),
  name: varchar('name', { length: 255 }).notNull(),
  description: text('description'),
  instructions: text('instructions'),
  provider: varchar('provider', { length: 50 }).notNull(),
  model: varchar('model', { length: 100 }).notNull(),
  modelParameters: jsonb('modelParameters'),
  tools: text('tools').array(),
  accessLevel: integer('accessLevel'),
  recursionLimit: integer('recursionLimit'),
  createdAt: timestamp('createdAt', { withTimezone: true }),
  updatedAt: timestamp('updatedAt', { withTimezone: true }),
});

export type AgentRow = typeof agents.$inferSelect;
