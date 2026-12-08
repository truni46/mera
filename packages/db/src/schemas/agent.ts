import { randomUUID } from 'node:crypto';
import {
  boolean,
  index,
  jsonb,
  pgTable,
  primaryKey,
  text,
  uniqueIndex,
  varchar,
} from 'drizzle-orm/pg-core';
import { createInsertSchema } from 'drizzle-zod';
import { z } from 'zod';

import { softDeleteColumns, timestamps } from './_helpers';
import { files, knowledgeBases } from './file';
import { users } from './user';

/** Agent visibility — shared by the column and the insert schema. */
export const AGENT_VISIBILITY = ['private', 'public'] as const;

/** A reusable AI assistant — system role, model, skills, knowledge, memory. */
export const agents = pgTable(
  'agents',
  {
    id: text('id')
      .primaryKey()
      .$defaultFn(() => randomUUID()),
    slug: varchar('slug', { length: 100 }).$defaultFn(() => randomUUID().slice(0, 8)),
    title: varchar('title', { length: 255 }),
    name: varchar('name', { length: 255 }),
    description: varchar('description', { length: 1000 }),
    tags: jsonb('tags').$type<string[]>().default([]),
    avatar: text('avatar'),
    backgroundColor: text('backgroundColor'),
    metadata: jsonb('metadata').$type<Record<string, unknown>>(),
    profile: jsonb('profile').$type<Record<string, unknown>>(),
    plugins: jsonb('plugins').$type<unknown[]>(),
    agencyConfig: jsonb('agencyConfig').$type<Record<string, unknown>>(),
    chatConfig: jsonb('chatConfig').$type<Record<string, unknown>>(),
    fewShots: jsonb('fewShots'),
    model: text('model'),
    provider: text('provider'),
    params: jsonb('params').$type<Record<string, unknown>>().default({}),
    systemRole: text('systemRole'),
    tts: jsonb('tts').$type<Record<string, unknown>>(),
    virtual: boolean('virtual').default(false),
    pinned: boolean('pinned'),
    openingMessage: text('openingMessage'),
    openingQuestions: text('openingQuestions').array().default([]),
    userId: text('userId')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    visibility: text('visibility', { enum: AGENT_VISIBILITY }).default('public').notNull(),
    ...softDeleteColumns(),
    ...timestamps,
  },
  (t) => [
    index('agents_user_id_idx').on(t.userId),
    index('agents_title_idx').on(t.title),
    uniqueIndex('agents_slug_user_id_unique').on(t.slug, t.userId),
  ],
);

export const agentsKnowledgeBases = pgTable(
  'agents_knowledge_bases',
  {
    agentId: text('agentId')
      .notNull()
      .references(() => agents.id, { onDelete: 'cascade' }),
    knowledgeBaseId: text('knowledgeBaseId')
      .notNull()
      .references(() => knowledgeBases.id, { onDelete: 'cascade' }),
    userId: text('userId')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    enabled: boolean('enabled').default(true),
    ...timestamps,
  },
  (t) => [
    primaryKey({ columns: [t.agentId, t.knowledgeBaseId] }),
    index('agents_knowledge_bases_user_id_idx').on(t.userId),
  ],
);

export const agentsFiles = pgTable(
  'agents_files',
  {
    fileId: text('fileId')
      .notNull()
      .references(() => files.id, { onDelete: 'cascade' }),
    agentId: text('agentId')
      .notNull()
      .references(() => agents.id, { onDelete: 'cascade' }),
    enabled: boolean('enabled').default(true),
    userId: text('userId')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    ...timestamps,
  },
  (t) => [
    primaryKey({ columns: [t.fileId, t.agentId] }),
    index('agents_files_user_id_idx').on(t.userId),
  ],
);

export const insertAgentSchema = createInsertSchema(agents, {
  visibility: z.enum(AGENT_VISIBILITY).optional(),
});

export type AgentItem = typeof agents.$inferSelect;
export type NewAgent = typeof agents.$inferInsert;
