import { randomUUID } from 'node:crypto';
import { sql } from 'drizzle-orm';
import {
  type AnyPgColumn,
  boolean,
  index,
  integer,
  jsonb,
  numeric,
  pgTable,
  real,
  text,
  uniqueIndex,
  varchar,
  vector,
} from 'drizzle-orm/pg-core';
import { createInsertSchema } from 'drizzle-zod';

import { softDeleteColumns, timestamptz, timestamps } from './_helpers';
import { agents } from './agent';
import { users } from './user';

/** Embedding dimension for memory vectors — must match the embedding model and the `embeddings` table. */
const MEMORY_VECTOR_DIM = 1024;
const vector1024 = (name: string) => vector(name, { dimensions: MEMORY_VECTOR_DIM });

/**
 * Lifecycle of a memory: `captured` on extraction, `active` once it may be
 * recalled, `archived` when it should no longer surface.
 */
export const USER_MEMORY_STATE = ['captured', 'active', 'archived'] as const;

/** Who may see a memory row. Personal memory stays `private`; agent memory may be `public`. */
export const USER_MEMORY_VISIBILITY = ['private', 'public'] as const;

/** Who performed a memory operation. */
export const USER_MEMORY_OPERATION_ACTOR = ['pipeline', 'user', 'agent'] as const;

/** `pending` operations are the review queue; `applied`/`rejected` are resolved. */
export const USER_MEMORY_OPERATION_STATE = ['pending', 'applied', 'rejected'] as const;

/** The user the memory is about. */
export const USER_MEMORY_PROFILE = 'default';

const associatedEntries = () => jsonb().$type<
  { extra?: Record<string, unknown>; name?: string; type?: string }[]
>();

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
    summaryVector: vector1024('summaryVector'),
    details: text('details'),
    detailsVector: vector1024('detailsVector'),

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

/**
 * A person, organization, product, repository or place the user deals with.
 * Names, facts (identities) and preferences hang off entities. The user is the
 * entity with `isSelf`. Like every layer it has a parent row in `user_memories`.
 */
export const userMemoryEntities = pgTable(
  'user_memory_entities',
  {
    id: text('id')
      .primaryKey()
      .$defaultFn(() => randomUUID()),
    // A fund under its firm, a subsidiary under its group.
    parentEntityId: text('parentEntityId').references((): AnyPgColumn => userMemoryEntities.id, {
      onDelete: 'set null',
    }),
    userId: text('userId').references(() => users.id, { onDelete: 'cascade' }),
    agentId: text('agentId').references(() => agents.id, { onDelete: 'cascade' }),
    userMemoryId: text('userMemoryId').references(() => userMemories.id, { onDelete: 'cascade' }),

    metadata: jsonb('metadata').$type<Record<string, unknown>>(),

    name: text('name').notNull(),
    type: text('type').default('other').notNull(),
    relationship: varchar('relationship'),
    role: text('role'),
    description: text('description'),
    descriptionVector: vector1024('descriptionVector'),
    isSelf: boolean('isSelf').default(false).notNull(),

    visibility: text('visibility', { enum: USER_MEMORY_VISIBILITY }).default('private').notNull(),

    ...timestamps,
  },
  (t) => [
    index('user_memory_entities_description_vector_idx').using(
      'hnsw',
      t.descriptionVector.op('vector_cosine_ops'),
    ),
    index('user_memory_entities_user_id_idx').on(t.userId),
    index('user_memory_entities_parent_entity_id_idx').on(t.parentEntityId),
    index('user_memory_entities_user_memory_id_idx').on(t.userMemoryId),
    index('user_memory_entities_agent_id_idx').on(t.agentId),
    uniqueIndex('user_memory_entities_user_id_self_unique')
      .on(t.userId)
      .where(sql`${t.isSelf}`),
  ],
);

/** Every name an entity goes by, including old names and corrected-away ones. */
export const userMemoryEntityNames = pgTable(
  'user_memory_entity_names',
  {
    id: text('id')
      .primaryKey()
      .$defaultFn(() => randomUUID()),
    entityId: text('entityId')
      .notNull()
      .references(() => userMemoryEntities.id, { onDelete: 'cascade' }),
    userId: text('userId').references(() => users.id, { onDelete: 'cascade' }),

    metadata: jsonb('metadata').$type<Record<string, unknown>>(),

    name: text('name').notNull(),
    // Lower-cased, whitespace-collapsed form used for exact resolution.
    normalized: text('normalized').notNull(),
    kind: text('kind').default('alias').notNull(),
    // The memory that stated this name.
    sourceMemoryId: text('sourceMemoryId').references(() => userMemories.id, {
      onDelete: 'set null',
    }),

    ...timestamps,
  },
  (t) => [
    uniqueIndex('user_memory_entity_names_entity_id_normalized_unique').on(
      t.entityId,
      t.normalized,
    ),
    index('user_memory_entity_names_user_id_normalized_idx').on(t.userId, t.normalized),
  ],
);

/** A durable fact about an entity or the user. */
export const userMemoryIdentities = pgTable(
  'user_memory_identities',
  {
    id: text('id')
      .primaryKey()
      .$defaultFn(() => randomUUID()),
    userId: text('userId').references(() => users.id, { onDelete: 'cascade' }),
    userMemoryId: text('userMemoryId').references(() => userMemories.id, { onDelete: 'cascade' }),

    metadata: jsonb('metadata').$type<Record<string, unknown>>(),
    tags: text('tags').array(),

    type: varchar('type'),
    description: text('description'),
    descriptionVector: vector1024('descriptionVector'),
    episodicDate: timestamptz('episodicDate'),
    relationship: varchar('relationship'),
    role: text('role'),
    // The entity this fact is about; null for rows from before entities existed.
    entityId: text('entityId').references(() => userMemoryEntities.id, { onDelete: 'set null' }),

    capturedAt: timestamptz('capturedAt').notNull().defaultNow(),

    ...timestamps,
  },
  (t) => [
    index('user_memory_identities_description_vector_idx').using(
      'hnsw',
      t.descriptionVector.op('vector_cosine_ops'),
    ),
    index('user_memory_identities_type_idx').on(t.type),
    index('user_memory_identities_user_id_idx').on(t.userId),
    index('user_memory_identities_user_memory_id_idx').on(t.userMemoryId),
    index('user_memory_identities_entity_id_idx').on(t.entityId),
  ],
);

/** A preference held by an entity, optionally scoped to a situation. */
export const userMemoryPreferences = pgTable(
  'user_memory_preferences',
  {
    id: text('id')
      .primaryKey()
      .$defaultFn(() => randomUUID()),
    userId: text('userId').references(() => users.id, { onDelete: 'cascade' }),
    userMemoryId: text('userMemoryId').references(() => userMemories.id, { onDelete: 'cascade' }),

    metadata: jsonb('metadata').$type<Record<string, unknown>>(),
    tags: text('tags').array(),

    conclusionDirectives: text('conclusionDirectives'),
    conclusionDirectivesVector: vector1024('conclusionDirectivesVector'),
    type: varchar('type'),
    suggestions: text('suggestions'),
    scorePriority: numeric('scorePriority', { mode: 'number' }).default(0),

    // Whose preference this is; null means the user.
    holderEntityId: text('holderEntityId').references(() => userMemoryEntities.id, {
      onDelete: 'set null',
    }),
    // Set when the rule only applies while this entity is involved.
    appliesToEntityId: text('appliesToEntityId').references(() => userMemoryEntities.id, {
      onDelete: 'set null',
    }),
    // Situation the preference applies to, e.g. weekly reports.
    scope: text('scope'),
    evidenceSource: varchar('evidenceSource'),
    evidenceCount: integer('evidenceCount').notNull().default(1),
    lastEvidenceAt: timestamptz('lastEvidenceAt'),

    capturedAt: timestamptz('capturedAt').notNull().defaultNow(),

    ...timestamps,
  },
  (t) => [
    index('user_memory_preferences_conclusion_directives_vector_idx').using(
      'hnsw',
      t.conclusionDirectivesVector.op('vector_cosine_ops'),
    ),
    index('user_memory_preferences_user_id_idx').on(t.userId),
    index('user_memory_preferences_user_memory_id_idx').on(t.userMemoryId),
    index('user_memory_preferences_holder_entity_id_idx').on(t.holderEntityId),
    index('user_memory_preferences_applies_to_entity_id_idx').on(t.appliesToEntityId),
  ],
);

/** An ongoing situation the user is in (a project, a deal, an investigation). */
export const userMemoryContexts = pgTable(
  'user_memory_contexts',
  {
    id: text('id')
      .primaryKey()
      .$defaultFn(() => randomUUID()),
    userId: text('userId').references(() => users.id, { onDelete: 'cascade' }),
    userMemoryId: text('userMemoryId').references(() => userMemories.id, { onDelete: 'cascade' }),

    metadata: jsonb('metadata').$type<Record<string, unknown>>(),
    tags: text('tags').array(),
    associatedObjects: associatedEntries(),
    associatedSubjects: associatedEntries(),

    title: text('title'),
    description: text('description'),
    descriptionVector: vector1024('descriptionVector'),
    type: varchar('type'),
    currentStatus: text('currentStatus'),

    scoreImpact: numeric('scoreImpact', { mode: 'number' }).default(0),
    scoreUrgency: numeric('scoreUrgency', { mode: 'number' }).default(0),

    // Where things stand now, synthesized from the dossiers' evidence.
    now: text('now'),
    nextSteps: jsonb('nextSteps').$type<string[]>(),
    openQuestions: jsonb('openQuestions').$type<string[]>(),
    firstSeenAt: timestamptz('firstSeenAt'),
    // Status is derived from this, not from what an extractor wrote.
    lastEvidenceAt: timestamptz('lastEvidenceAt'),
    // Last periodic regroup that rewrote this context.
    synthesizedAt: timestamptz('synthesizedAt'),

    capturedAt: timestamptz('capturedAt').notNull().defaultNow(),

    ...timestamps,
  },
  (t) => [
    index('user_memory_contexts_description_vector_idx').using(
      'hnsw',
      t.descriptionVector.op('vector_cosine_ops'),
    ),
    index('user_memory_contexts_type_idx').on(t.type),
    index('user_memory_contexts_user_id_idx').on(t.userId),
    index('user_memory_contexts_user_memory_id_idx').on(t.userMemoryId),
    index('user_memory_contexts_user_id_last_evidence_at_idx').on(t.userId, t.lastEvidenceAt),
  ],
);

/** A concrete item inside a context (one feature, one deal). Activities are its evidence. */
export const userMemoryDossiers = pgTable(
  'user_memory_dossiers',
  {
    id: text('id')
      .primaryKey()
      .$defaultFn(() => randomUUID()),
    // Null until the periodic regroup places the dossier in a context.
    contextId: text('contextId').references(() => userMemoryContexts.id, { onDelete: 'set null' }),
    userId: text('userId').references(() => users.id, { onDelete: 'cascade' }),
    // Owning agent when this is the agent's own memory; null for personal memory.
    agentId: text('agentId').references(() => agents.id, { onDelete: 'cascade' }),
    userMemoryId: text('userMemoryId').references(() => userMemories.id, { onDelete: 'cascade' }),

    metadata: jsonb('metadata').$type<Record<string, unknown>>(),

    title: text('title'),
    summary: text('summary'),
    summaryVector: vector1024('summaryVector'),
    now: text('now'),
    decisions: jsonb('decisions').$type<Record<string, unknown>[]>(),

    status: text('status').default('active').notNull(),
    firstSeenAt: timestamptz('firstSeenAt'),
    lastEvidenceAt: timestamptz('lastEvidenceAt'),
    activityCount: integer('activityCount').notNull().default(0),

    visibility: text('visibility', { enum: USER_MEMORY_VISIBILITY }).default('private').notNull(),

    ...timestamps,
  },
  (t) => [
    index('user_memory_dossiers_summary_vector_idx').using(
      'hnsw',
      t.summaryVector.op('vector_cosine_ops'),
    ),
    index('user_memory_dossiers_context_id_idx').on(t.contextId),
    index('user_memory_dossiers_user_id_last_evidence_at_idx').on(t.userId, t.lastEvidenceAt),
    index('user_memory_dossiers_user_memory_id_idx').on(t.userMemoryId),
    index('user_memory_dossiers_agent_id_idx').on(t.agentId),
  ],
);

/** Something the user did. Activities are evidence for a dossier; written once, not edited. */
export const userMemoryActivities = pgTable(
  'user_memory_activities',
  {
    id: text('id')
      .primaryKey()
      .$defaultFn(() => randomUUID()),
    userId: text('userId').references(() => users.id, { onDelete: 'cascade' }),
    userMemoryId: text('userMemoryId').references(() => userMemories.id, { onDelete: 'cascade' }),

    metadata: jsonb('metadata').$type<Record<string, unknown>>(),
    tags: text('tags').array(),

    type: varchar('type').notNull(),
    status: varchar('status').notNull().default('pending'),
    timezone: varchar('timezone'),
    startsAt: timestamptz('startsAt'),
    endsAt: timestamptz('endsAt'),

    associatedObjects: associatedEntries(),
    associatedSubjects: associatedEntries(),
    associatedLocations: associatedEntries(),

    notes: text('notes'),
    narrative: text('narrative'),
    narrativeVector: vector1024('narrativeVector'),
    feedback: text('feedback'),
    feedbackVector: vector1024('feedbackVector'),

    dossierId: text('dossierId').references(() => userMemoryDossiers.id, { onDelete: 'set null' }),
    // False for evidence that should never be injected on its own (cron logs).
    injectable: boolean('injectable').notNull().default(true),

    capturedAt: timestamptz('capturedAt').notNull().defaultNow(),

    ...timestamps,
  },
  (t) => [
    index('user_memory_activities_narrative_vector_idx').using(
      'hnsw',
      t.narrativeVector.op('vector_cosine_ops'),
    ),
    index('user_memory_activities_feedback_vector_idx').using(
      'hnsw',
      t.feedbackVector.op('vector_cosine_ops'),
    ),
    index('user_memory_activities_type_idx').on(t.type),
    index('user_memory_activities_user_id_idx').on(t.userId),
    index('user_memory_activities_user_memory_id_idx').on(t.userMemoryId),
    index('user_memory_activities_status_idx').on(t.status),
    index('user_memory_activities_dossier_id_idx')
      .on(t.dossierId)
      .where(sql`${t.dossierId} IS NOT NULL`),
  ],
);

/**
 * Graph relations between memories. Both ends are `user_memories` rows, so any
 * layer can be a node. One-to-many backbone links stay as columns; edges carry
 * what does not fit one: which memories mention an entity, which memories
 * contrast or supersede each other.
 */
export const userMemoryEdges = pgTable(
  'user_memory_edges',
  {
    id: text('id')
      .primaryKey()
      .$defaultFn(() => randomUUID()),
    sourceMemoryId: text('sourceMemoryId')
      .notNull()
      .references(() => userMemories.id, { onDelete: 'cascade' }),
    targetMemoryId: text('targetMemoryId')
      .notNull()
      .references(() => userMemories.id, { onDelete: 'cascade' }),
    userId: text('userId').references(() => users.id, { onDelete: 'cascade' }),

    metadata: jsonb('metadata').$type<Record<string, unknown>>(),

    relation: text('relation').notNull(),
    // How many memories stated or implied this relation; raises confidence.
    evidenceCount: integer('evidenceCount').notNull().default(1),

    ...timestamps,
  },
  (t) => [
    uniqueIndex('user_memory_edges_source_target_relation_unique').on(
      t.sourceMemoryId,
      t.targetMemoryId,
      t.relation,
    ),
    index('user_memory_edges_target_memory_id_relation_idx').on(t.targetMemoryId, t.relation),
    index('user_memory_edges_user_id_relation_idx').on(t.userId, t.relation),
  ],
);

/** The synthesized narrative of who the user is, one document per profile. */
export const userMemoryPersonaDocuments = pgTable(
  'user_memory_persona_documents',
  {
    id: text('id')
      .primaryKey()
      .$defaultFn(() => randomUUID()),
    userId: text('userId').references(() => users.id, { onDelete: 'cascade' }),
    profile: varchar('profile').default(USER_MEMORY_PROFILE).notNull(),

    tagline: text('tagline'),
    persona: text('persona'),
    memoryIds: jsonb('memoryIds').$type<string[]>(),
    sourceIds: jsonb('sourceIds').$type<string[]>(),
    metadata: jsonb('metadata').$type<Record<string, unknown>>(),

    version: integer('version').notNull().default(1),
    capturedAt: timestamptz('capturedAt').notNull().defaultNow(),

    ...timestamps,
  },
  (t) => [
    uniqueIndex('user_memory_persona_documents_user_id_profile_unique').on(t.userId, t.profile),
    index('user_memory_persona_documents_user_id_idx').on(t.userId),
  ],
);

/** One snapshot per persona edit, with the diff and reasoning that produced it. */
export const userMemoryPersonaDocumentHistories = pgTable(
  'user_memory_persona_document_histories',
  {
    id: text('id')
      .primaryKey()
      .$defaultFn(() => randomUUID()),
    userId: text('userId').references(() => users.id, { onDelete: 'cascade' }),
    personaId: text('personaId').references(() => userMemoryPersonaDocuments.id, {
      onDelete: 'cascade',
    }),
    profile: varchar('profile').default(USER_MEMORY_PROFILE).notNull(),

    snapshotPersona: text('snapshotPersona'),
    snapshotTagline: text('snapshotTagline'),
    reasoning: text('reasoning'),
    diffPersona: text('diffPersona'),
    diffTagline: text('diffTagline'),
    snapshot: text('snapshot'),
    summary: text('summary'),
    editedBy: varchar('editedBy').default('agent'),

    memoryIds: jsonb('memoryIds').$type<string[]>(),
    sourceIds: jsonb('sourceIds').$type<string[]>(),
    metadata: jsonb('metadata').$type<Record<string, unknown>>(),

    previousVersion: integer('previousVersion'),
    nextVersion: integer('nextVersion'),
    capturedAt: timestamptz('capturedAt').notNull().defaultNow(),

    ...timestamps,
  },
  (t) => [
    index('user_memory_persona_document_histories_persona_id_idx').on(t.personaId),
    index('user_memory_persona_document_histories_user_id_idx').on(t.userId),
    index('user_memory_persona_document_histories_profile_idx').on(t.profile),
  ],
);

export const insertUserMemorySchema = createInsertSchema(userMemories);
export const insertUserMemoryOperationSchema = createInsertSchema(userMemoryOperations);

export type UserMemoryItem = typeof userMemories.$inferSelect;
export type NewUserMemory = typeof userMemories.$inferInsert;
export type UserMemoryOperationItem = typeof userMemoryOperations.$inferSelect;
export type NewUserMemoryOperation = typeof userMemoryOperations.$inferInsert;

export type UserMemoryEntityItem = typeof userMemoryEntities.$inferSelect;
export type NewUserMemoryEntity = typeof userMemoryEntities.$inferInsert;
export type UserMemoryEntityNameItem = typeof userMemoryEntityNames.$inferSelect;
export type NewUserMemoryEntityName = typeof userMemoryEntityNames.$inferInsert;
export type UserMemoryIdentityItem = typeof userMemoryIdentities.$inferSelect;
export type NewUserMemoryIdentity = typeof userMemoryIdentities.$inferInsert;
export type UserMemoryPreferenceItem = typeof userMemoryPreferences.$inferSelect;
export type NewUserMemoryPreference = typeof userMemoryPreferences.$inferInsert;
export type UserMemoryContextItem = typeof userMemoryContexts.$inferSelect;
export type NewUserMemoryContext = typeof userMemoryContexts.$inferInsert;
export type UserMemoryDossierItem = typeof userMemoryDossiers.$inferSelect;
export type NewUserMemoryDossier = typeof userMemoryDossiers.$inferInsert;
export type UserMemoryActivityItem = typeof userMemoryActivities.$inferSelect;
export type NewUserMemoryActivity = typeof userMemoryActivities.$inferInsert;
export type UserMemoryEdgeItem = typeof userMemoryEdges.$inferSelect;
export type NewUserMemoryEdge = typeof userMemoryEdges.$inferInsert;
export type UserMemoryPersonaDocumentItem = typeof userMemoryPersonaDocuments.$inferSelect;
export type NewUserMemoryPersonaDocument = typeof userMemoryPersonaDocuments.$inferInsert;
export type UserMemoryPersonaDocumentHistoryItem =
  typeof userMemoryPersonaDocumentHistories.$inferSelect;
export type NewUserMemoryPersonaDocumentHistory =
  typeof userMemoryPersonaDocumentHistories.$inferInsert;
