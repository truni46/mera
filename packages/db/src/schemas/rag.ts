import {
  index,
  integer,
  jsonb,
  pgTable,
  primaryKey,
  text,
  uuid,
  varchar,
  vector,
} from 'drizzle-orm/pg-core';

import { createdAt, timestamps } from './_helpers';
import { documents } from './file';
import { users } from './user';

/** A searchable segment of a file/document. */
export const chunks = pgTable(
  'chunks',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    text: text('text'),
    abstract: text('abstract'),
    metadata: jsonb('metadata').$type<Record<string, unknown>>(),
    index: integer('index'),
    type: varchar('type'),
    userId: text('userId').references(() => users.id, { onDelete: 'cascade' }),
    ...timestamps,
  },
  (t) => [index('chunks_user_id_idx').on(t.userId)],
);

/** pgvector embedding for a chunk. Dimensions must match the chosen model. */
export const embeddings = pgTable(
  'embeddings',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    chunkId: uuid('chunkId')
      .references(() => chunks.id, { onDelete: 'cascade' })
      .unique(),
    embeddings: vector('embeddings', { dimensions: 1024 }),
    model: text('model'),
    userId: text('userId').references(() => users.id, { onDelete: 'cascade' }),
  },
  (t) => [index('embeddings_chunk_id_idx').on(t.chunkId)],
);

export const documentChunks = pgTable(
  'document_chunks',
  {
    documentId: varchar('documentId', { length: 255 })
      .notNull()
      .references(() => documents.id, { onDelete: 'cascade' }),
    chunkId: uuid('chunkId')
      .notNull()
      .references(() => chunks.id, { onDelete: 'cascade' }),
    pageIndex: integer('pageIndex'),
    userId: text('userId')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    createdAt: createdAt(),
  },
  (t) => [
    primaryKey({ columns: [t.documentId, t.chunkId] }),
    index('document_chunks_chunk_id_idx').on(t.chunkId),
  ],
);

export type ChunkItem = typeof chunks.$inferSelect;
export type NewChunkItem = typeof chunks.$inferInsert;
export type EmbeddingItem = typeof embeddings.$inferSelect;
export type NewEmbeddingItem = typeof embeddings.$inferInsert;
