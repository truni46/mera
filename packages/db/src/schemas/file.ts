import { randomUUID } from 'node:crypto';
import type { AnyPgColumn } from 'drizzle-orm/pg-core';
import {
  boolean,
  index,
  integer,
  jsonb,
  pgTable,
  primaryKey,
  text,
  uuid,
  varchar,
} from 'drizzle-orm/pg-core';
import { createInsertSchema } from 'drizzle-zod';
import { z } from 'zod';

import { accessedAt, createdAt, softDeleteColumns, timestamps } from './_helpers';
import { asyncTasks } from './task';
import { users } from './user';

export const KNOWLEDGE_BASE_VISIBILITY = ['private', 'public'] as const;

/** Deduped file payload, addressed by content hash (sha256). */
export const globalFiles = pgTable(
  'global_files',
  {
    hashId: varchar('hashId', { length: 64 }).primaryKey(),
    fileType: varchar('fileType', { length: 255 }).notNull(),
    size: integer('size').notNull(),
    url: text('url').notNull(),
    metadata: jsonb('metadata').$type<Record<string, unknown>>(),
    creator: text('creator')
      .notNull()
      .references(() => users.id, { onDelete: 'set null' }),
    createdAt: createdAt(),
    accessedAt: accessedAt(),
  },
  (t) => [index('global_files_creator_idx').on(t.creator)],
);

export const knowledgeBases = pgTable(
  'knowledge_bases',
  {
    id: text('id')
      .primaryKey()
      .$defaultFn(() => randomUUID()),
    name: text('name').notNull(),
    description: text('description'),
    avatar: text('avatar'),
    /** `agent` | `project` for a dedicated library; NULL for an ordinary one. */
    type: text('type'),
    isPublic: boolean('isPublic').default(false),
    settings: jsonb('settings').$type<Record<string, unknown>>(),
    userId: text('userId')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    visibility: text('visibility', { enum: KNOWLEDGE_BASE_VISIBILITY })
      .default('public')
      .notNull(),
    ...softDeleteColumns(),
    ...timestamps,
  },
  (t) => [index('knowledge_bases_user_id_idx').on(t.userId)],
);

export const files = pgTable(
  'files',
  {
    id: text('id')
      .primaryKey()
      .$defaultFn(() => randomUUID()),
    userId: text('userId')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    /** mime type */
    fileType: varchar('fileType', { length: 255 }).notNull(),
    fileHash: varchar('fileHash', { length: 64 }).references(() => globalFiles.hashId, {
      onDelete: 'no action',
    }),
    name: text('name').notNull(),
    size: integer('size').notNull(),
    url: text('url').notNull(),
    source: text('source'),
    parentId: varchar('parentId', { length: 255 }).references((): AnyPgColumn => documents.id, {
      onDelete: 'set null',
    }),
    metadata: jsonb('metadata').$type<Record<string, unknown>>(),
    chunkTaskId: uuid('chunkTaskId').references(() => asyncTasks.id, { onDelete: 'set null' }),
    embeddingTaskId: uuid('embeddingTaskId').references(() => asyncTasks.id, {
      onDelete: 'set null',
    }),
    visibility: text('visibility', { enum: ['private', 'public'] }).default('public').notNull(),
    ...softDeleteColumns(),
    ...timestamps,
  },
  (t) => [
    index('files_user_id_idx').on(t.userId),
    index('files_hash_idx').on(t.fileHash),
    index('files_parent_id_idx').on(t.parentId),
  ],
);

export const knowledgeBaseFiles = pgTable(
  'knowledge_base_files',
  {
    knowledgeBaseId: text('knowledgeBaseId')
      .notNull()
      .references(() => knowledgeBases.id, { onDelete: 'cascade' }),
    fileId: text('fileId')
      .notNull()
      .references(() => files.id, { onDelete: 'cascade' }),
    userId: text('userId')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    createdAt: createdAt(),
  },
  (t) => [
    primaryKey({ columns: [t.knowledgeBaseId, t.fileId] }),
    index('knowledge_base_files_user_id_idx').on(t.userId),
  ],
);

/** Parsed document content (from a file, web, or an agent), with a folder tree. */
export const documents = pgTable(
  'documents',
  {
    id: varchar('id', { length: 255 })
      .primaryKey()
      .$defaultFn(() => randomUUID()),
    title: text('title'),
    description: text('description'),
    content: text('content'),
    /** `custom/folder` marks a folder node. */
    fileType: varchar('fileType', { length: 255 }).notNull(),
    filename: text('filename'),
    totalCharCount: integer('totalCharCount').notNull(),
    totalLineCount: integer('totalLineCount').notNull(),
    metadata: jsonb('metadata').$type<Record<string, unknown>>(),
    pages: jsonb('pages').$type<unknown[]>(),
    sourceType: text('sourceType', {
      enum: ['file', 'web', 'api', 'topic', 'agent'],
    }).notNull(),
    source: text('source').notNull(),
    fileId: text('fileId').references((): AnyPgColumn => files.id, { onDelete: 'set null' }),
    knowledgeBaseId: text('knowledgeBaseId').references(() => knowledgeBases.id, {
      onDelete: 'set null',
    }),
    parentId: varchar('parentId', { length: 255 }).references((): AnyPgColumn => documents.id, {
      onDelete: 'set null',
    }),
    userId: text('userId')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    editorData: jsonb('editorData').$type<Record<string, unknown>>(),
    slug: varchar('slug', { length: 255 }),
    visibility: text('visibility', { enum: ['private', 'public'] }).default('public').notNull(),
    ...softDeleteColumns(),
    ...timestamps,
  },
  (t) => [
    index('documents_source_idx').on(t.source),
    index('documents_file_type_idx').on(t.fileType),
    index('documents_source_type_idx').on(t.sourceType),
    index('documents_user_id_idx').on(t.userId),
    index('documents_file_id_idx').on(t.fileId),
    index('documents_parent_id_idx').on(t.parentId),
    index('documents_knowledge_base_id_idx').on(t.knowledgeBaseId),
  ],
);

export const insertKnowledgeBasesSchema = createInsertSchema(knowledgeBases, {
  visibility: z.enum(KNOWLEDGE_BASE_VISIBILITY).optional(),
});
export const insertDocumentSchema = createInsertSchema(documents);

export type GlobalFileItem = typeof globalFiles.$inferSelect;
export type NewGlobalFile = typeof globalFiles.$inferInsert;
export type KnowledgeBaseItem = typeof knowledgeBases.$inferSelect;
export type NewKnowledgeBase = typeof knowledgeBases.$inferInsert;
export type FileItem = typeof files.$inferSelect;
export type NewFile = typeof files.$inferInsert;
export type DocumentItem = typeof documents.$inferSelect;
export type NewDocument = typeof documents.$inferInsert;
