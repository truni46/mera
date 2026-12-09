import { randomUUID } from 'node:crypto';
import { boolean, index, integer, jsonb, pgTable, real, text, varchar, vector } from 'drizzle-orm/pg-core';
import { createInsertSchema } from 'drizzle-zod';

import { softDeleteColumns, timestamptz, timestamps } from './_helpers';
import { users } from './user';

/** Embedding dimension for memory vectors — must match the embedding model and the `embeddings` table. */
const MEMORY_VECTOR_DIM = 1024;

/**
 * Lifecycle of a memory: `captured` on extraction, `active` once it may be
 * recalled, `archived` when it should no longer surface.
 */
export const USER_MEMORY_STATE = ['captured', 'active', 'archived'] as const;

/** Who performed a memory operation. */
export const USER_MEMORY_OPERATION_ACTOR = ['pipeline', 'user', 'agent'] as const;

/** `pending` operations are the review queue; `applied`/`rejected` are resolved. */
export const USER_MEMORY_OPERATION_STATE = ['pending', 'applied', 'rejected'] as const;

/**
 * User memory: structured facts extracted from conversations and recalled into
 * context. Every structured layer (identity, preference, activity, context,
 * dossier, entity, persona) hangs off a row here via `userMemoryId`.
 */
export const userMemories = pgTable(
  'user_memories',
  {
    id: text('id')
      .primaryKey()
      .$defaultFn(() => randomUUID()),
    userId: text('userId')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),

    memoryCategory: varchar('memoryCategory'),
    memoryLayer: varchar('memoryLayer'),
    memoryType: varchar('memoryType'),
    metadata: jsonb('metadata').$type<Record<string, unknown>>(),
    tags: text('tags').array(),

    title: varchar('title'),
    summary: text('summary'),
    summaryVector: vector('summaryVector', { dimensions: MEMORY_VECTOR_DIM }),
    details: text('details'),
    detailsVector: vector('detailsVector', { dimensions: MEMORY_VECTOR_DIM }),

    status: varchar('status'),
    state: text('state', { enum: USER_MEMORY_STATE }),
    // Set when the user edits a memory; consolidation then leaves it alone.
    userLocked: boolean('userLocked').default(false).notNull(),

    accessedCount: integer('accessedCount').default(0).notNull(),
    lastAccessedAt: timestamptz('lastAccessedAt'),
    capturedAt: timestamptz('capturedAt').notNull().defaultNow(),

    ...softDeleteColumns(),
    ...timestamps,
  },
  (t) => [
    index('user_memories_user_id_idx').on(t.userId),
    index('user_memories_summary_vector_idx').using('hnsw', t.summaryVector.op('vector_cosine_ops')),
    index('user_memories_details_vector_idx').using('hnsw', t.detailsVector.op('vector_cosine_ops')),
  ],
);

/**
 * Every structural change the pipeline, the user or an agent makes to memory,
 * with enough state to undo it. Pending rows are the review queue.
 */
export const userMemoryOperations = pgTable(
  'user_memory_operations',
  {
    id: text('id')
      .primaryKey()
      .$defaultFn(() => randomUUID()),
    userId: text('userId')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),

    metadata: jsonb('metadata').$type<Record<string, unknown>>(),
    op: text('op').notNull(),
    actor: text('actor', { enum: USER_MEMORY_OPERATION_ACTOR }).notNull(),
    // Ids the operation touches, keyed by role; before/after snapshots make it undoable.
    targets: jsonb('targets').$type<Record<string, unknown>>(),
    before: jsonb('before').$type<Record<string, unknown>>(),
    after: jsonb('after').$type<Record<string, unknown>>(),
    confidence: real('confidence'),
    reason: text('reason'),
    gate: varchar('gate'),
    state: text('state', { enum: USER_MEMORY_OPERATION_STATE }).notNull().default('pending'),
    resolvedAt: timestamptz('resolvedAt'),

    ...timestamps,
  },
  (t) => [
    index('user_memory_operations_user_id_idx').on(t.userId),
    index('user_memory_operations_state_idx').on(t.state),
  ],
);

export const insertUserMemorySchema = createInsertSchema(userMemories);
export const insertUserMemoryOperationSchema = createInsertSchema(userMemoryOperations);

export type UserMemoryItem = typeof userMemories.$inferSelect;
export type NewUserMemory = typeof userMemories.$inferInsert;
export type UserMemoryOperationItem = typeof userMemoryOperations.$inferSelect;
export type NewUserMemoryOperation = typeof userMemoryOperations.$inferInsert;
