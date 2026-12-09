CREATE TABLE "user_memory_activities" (
	"id" text PRIMARY KEY NOT NULL,
	"userId" text,
	"userMemoryId" text,
	"metadata" jsonb,
	"tags" text[],
	"type" varchar NOT NULL,
	"status" varchar DEFAULT 'pending' NOT NULL,
	"timezone" varchar,
	"startsAt" timestamp with time zone,
	"endsAt" timestamp with time zone,
	"associatedObjects" jsonb,
	"associatedSubjects" jsonb,
	"associatedLocations" jsonb,
	"notes" text,
	"narrative" text,
	"narrativeVector" vector(1024),
	"feedback" text,
	"feedbackVector" vector(1024),
	"dossierId" text,
	"injectable" boolean DEFAULT true NOT NULL,
	"capturedAt" timestamp with time zone DEFAULT now() NOT NULL,
	"accessedAt" timestamp with time zone DEFAULT now() NOT NULL,
	"createdAt" timestamp with time zone DEFAULT now() NOT NULL,
	"updatedAt" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "user_memory_contexts" (
	"id" text PRIMARY KEY NOT NULL,
	"userId" text,
	"userMemoryId" text,
	"metadata" jsonb,
	"tags" text[],
	"associatedObjects" jsonb,
	"associatedSubjects" jsonb,
	"title" text,
	"description" text,
	"descriptionVector" vector(1024),
	"type" varchar,
	"currentStatus" text,
	"scoreImpact" numeric DEFAULT 0,
	"scoreUrgency" numeric DEFAULT 0,
	"now" text,
	"nextSteps" jsonb,
	"openQuestions" jsonb,
	"firstSeenAt" timestamp with time zone,
	"lastEvidenceAt" timestamp with time zone,
	"synthesizedAt" timestamp with time zone,
	"capturedAt" timestamp with time zone DEFAULT now() NOT NULL,
	"accessedAt" timestamp with time zone DEFAULT now() NOT NULL,
	"createdAt" timestamp with time zone DEFAULT now() NOT NULL,
	"updatedAt" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "user_memory_dossiers" (
	"id" text PRIMARY KEY NOT NULL,
	"contextId" text,
	"userId" text,
	"agentId" text,
	"userMemoryId" text,
	"metadata" jsonb,
	"title" text,
	"summary" text,
	"summaryVector" vector(1024),
	"now" text,
	"decisions" jsonb,
	"status" text DEFAULT 'active' NOT NULL,
	"firstSeenAt" timestamp with time zone,
	"lastEvidenceAt" timestamp with time zone,
	"activityCount" integer DEFAULT 0 NOT NULL,
	"visibility" text DEFAULT 'private' NOT NULL,
	"accessedAt" timestamp with time zone DEFAULT now() NOT NULL,
	"createdAt" timestamp with time zone DEFAULT now() NOT NULL,
	"updatedAt" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "user_memory_edges" (
	"id" text PRIMARY KEY NOT NULL,
	"sourceMemoryId" text NOT NULL,
	"targetMemoryId" text NOT NULL,
	"userId" text,
	"metadata" jsonb,
	"relation" text NOT NULL,
	"evidenceCount" integer DEFAULT 1 NOT NULL,
	"accessedAt" timestamp with time zone DEFAULT now() NOT NULL,
	"createdAt" timestamp with time zone DEFAULT now() NOT NULL,
	"updatedAt" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "user_memory_entities" (
	"id" text PRIMARY KEY NOT NULL,
	"parentEntityId" text,
	"userId" text,
	"agentId" text,
	"userMemoryId" text,
	"metadata" jsonb,
	"name" text NOT NULL,
	"type" text DEFAULT 'other' NOT NULL,
	"relationship" varchar,
	"role" text,
	"description" text,
	"descriptionVector" vector(1024),
	"isSelf" boolean DEFAULT false NOT NULL,
	"visibility" text DEFAULT 'private' NOT NULL,
	"accessedAt" timestamp with time zone DEFAULT now() NOT NULL,
	"createdAt" timestamp with time zone DEFAULT now() NOT NULL,
	"updatedAt" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "user_memory_entity_names" (
	"id" text PRIMARY KEY NOT NULL,
	"entityId" text NOT NULL,
	"userId" text,
	"metadata" jsonb,
	"name" text NOT NULL,
	"normalized" text NOT NULL,
	"kind" text DEFAULT 'alias' NOT NULL,
	"sourceMemoryId" text,
	"accessedAt" timestamp with time zone DEFAULT now() NOT NULL,
	"createdAt" timestamp with time zone DEFAULT now() NOT NULL,
	"updatedAt" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "user_memory_identities" (
	"id" text PRIMARY KEY NOT NULL,
	"userId" text,
	"userMemoryId" text,
	"metadata" jsonb,
	"tags" text[],
	"type" varchar,
	"description" text,
	"descriptionVector" vector(1024),
	"episodicDate" timestamp with time zone,
	"relationship" varchar,
	"role" text,
	"entityId" text,
	"capturedAt" timestamp with time zone DEFAULT now() NOT NULL,
	"accessedAt" timestamp with time zone DEFAULT now() NOT NULL,
	"createdAt" timestamp with time zone DEFAULT now() NOT NULL,
	"updatedAt" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "user_memory_preferences" (
	"id" text PRIMARY KEY NOT NULL,
	"userId" text,
	"userMemoryId" text,
	"metadata" jsonb,
	"tags" text[],
	"conclusionDirectives" text,
	"conclusionDirectivesVector" vector(1024),
	"type" varchar,
	"suggestions" text,
	"scorePriority" numeric DEFAULT 0,
	"holderEntityId" text,
	"appliesToEntityId" text,
	"scope" text,
	"evidenceSource" varchar,
	"evidenceCount" integer DEFAULT 1 NOT NULL,
	"lastEvidenceAt" timestamp with time zone,
	"capturedAt" timestamp with time zone DEFAULT now() NOT NULL,
	"accessedAt" timestamp with time zone DEFAULT now() NOT NULL,
	"createdAt" timestamp with time zone DEFAULT now() NOT NULL,
	"updatedAt" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "user_memory_activities" ADD CONSTRAINT "user_memory_activities_userId_users_id_fk" FOREIGN KEY ("userId") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "user_memory_activities" ADD CONSTRAINT "user_memory_activities_userMemoryId_user_memories_id_fk" FOREIGN KEY ("userMemoryId") REFERENCES "public"."user_memories"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "user_memory_activities" ADD CONSTRAINT "user_memory_activities_dossierId_user_memory_dossiers_id_fk" FOREIGN KEY ("dossierId") REFERENCES "public"."user_memory_dossiers"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "user_memory_contexts" ADD CONSTRAINT "user_memory_contexts_userId_users_id_fk" FOREIGN KEY ("userId") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "user_memory_contexts" ADD CONSTRAINT "user_memory_contexts_userMemoryId_user_memories_id_fk" FOREIGN KEY ("userMemoryId") REFERENCES "public"."user_memories"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "user_memory_dossiers" ADD CONSTRAINT "user_memory_dossiers_contextId_user_memory_contexts_id_fk" FOREIGN KEY ("contextId") REFERENCES "public"."user_memory_contexts"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "user_memory_dossiers" ADD CONSTRAINT "user_memory_dossiers_userId_users_id_fk" FOREIGN KEY ("userId") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "user_memory_dossiers" ADD CONSTRAINT "user_memory_dossiers_agentId_agents_id_fk" FOREIGN KEY ("agentId") REFERENCES "public"."agents"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "user_memory_dossiers" ADD CONSTRAINT "user_memory_dossiers_userMemoryId_user_memories_id_fk" FOREIGN KEY ("userMemoryId") REFERENCES "public"."user_memories"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "user_memory_edges" ADD CONSTRAINT "user_memory_edges_sourceMemoryId_user_memories_id_fk" FOREIGN KEY ("sourceMemoryId") REFERENCES "public"."user_memories"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "user_memory_edges" ADD CONSTRAINT "user_memory_edges_targetMemoryId_user_memories_id_fk" FOREIGN KEY ("targetMemoryId") REFERENCES "public"."user_memories"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "user_memory_edges" ADD CONSTRAINT "user_memory_edges_userId_users_id_fk" FOREIGN KEY ("userId") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "user_memory_entities" ADD CONSTRAINT "user_memory_entities_parentEntityId_user_memory_entities_id_fk" FOREIGN KEY ("parentEntityId") REFERENCES "public"."user_memory_entities"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "user_memory_entities" ADD CONSTRAINT "user_memory_entities_userId_users_id_fk" FOREIGN KEY ("userId") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "user_memory_entities" ADD CONSTRAINT "user_memory_entities_agentId_agents_id_fk" FOREIGN KEY ("agentId") REFERENCES "public"."agents"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "user_memory_entities" ADD CONSTRAINT "user_memory_entities_userMemoryId_user_memories_id_fk" FOREIGN KEY ("userMemoryId") REFERENCES "public"."user_memories"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "user_memory_entity_names" ADD CONSTRAINT "user_memory_entity_names_entityId_user_memory_entities_id_fk" FOREIGN KEY ("entityId") REFERENCES "public"."user_memory_entities"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "user_memory_entity_names" ADD CONSTRAINT "user_memory_entity_names_userId_users_id_fk" FOREIGN KEY ("userId") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "user_memory_entity_names" ADD CONSTRAINT "user_memory_entity_names_sourceMemoryId_user_memories_id_fk" FOREIGN KEY ("sourceMemoryId") REFERENCES "public"."user_memories"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "user_memory_identities" ADD CONSTRAINT "user_memory_identities_userId_users_id_fk" FOREIGN KEY ("userId") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "user_memory_identities" ADD CONSTRAINT "user_memory_identities_userMemoryId_user_memories_id_fk" FOREIGN KEY ("userMemoryId") REFERENCES "public"."user_memories"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "user_memory_identities" ADD CONSTRAINT "user_memory_identities_entityId_user_memory_entities_id_fk" FOREIGN KEY ("entityId") REFERENCES "public"."user_memory_entities"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "user_memory_preferences" ADD CONSTRAINT "user_memory_preferences_userId_users_id_fk" FOREIGN KEY ("userId") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "user_memory_preferences" ADD CONSTRAINT "user_memory_preferences_userMemoryId_user_memories_id_fk" FOREIGN KEY ("userMemoryId") REFERENCES "public"."user_memories"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "user_memory_preferences" ADD CONSTRAINT "user_memory_preferences_holderEntityId_user_memory_entities_id_fk" FOREIGN KEY ("holderEntityId") REFERENCES "public"."user_memory_entities"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "user_memory_preferences" ADD CONSTRAINT "user_memory_preferences_appliesToEntityId_user_memory_entities_id_fk" FOREIGN KEY ("appliesToEntityId") REFERENCES "public"."user_memory_entities"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "user_memory_activities_narrative_vector_idx" ON "user_memory_activities" USING hnsw ("narrativeVector" vector_cosine_ops);--> statement-breakpoint
CREATE INDEX "user_memory_activities_feedback_vector_idx" ON "user_memory_activities" USING hnsw ("feedbackVector" vector_cosine_ops);--> statement-breakpoint
CREATE INDEX "user_memory_activities_type_idx" ON "user_memory_activities" USING btree ("type");--> statement-breakpoint
CREATE INDEX "user_memory_activities_user_id_idx" ON "user_memory_activities" USING btree ("userId");--> statement-breakpoint
CREATE INDEX "user_memory_activities_user_memory_id_idx" ON "user_memory_activities" USING btree ("userMemoryId");--> statement-breakpoint
CREATE INDEX "user_memory_activities_status_idx" ON "user_memory_activities" USING btree ("status");--> statement-breakpoint
CREATE INDEX "user_memory_activities_dossier_id_idx" ON "user_memory_activities" USING btree ("dossierId") WHERE "user_memory_activities"."dossierId" IS NOT NULL;--> statement-breakpoint
CREATE INDEX "user_memory_contexts_description_vector_idx" ON "user_memory_contexts" USING hnsw ("descriptionVector" vector_cosine_ops);--> statement-breakpoint
CREATE INDEX "user_memory_contexts_type_idx" ON "user_memory_contexts" USING btree ("type");--> statement-breakpoint
CREATE INDEX "user_memory_contexts_user_id_idx" ON "user_memory_contexts" USING btree ("userId");--> statement-breakpoint
CREATE INDEX "user_memory_contexts_user_memory_id_idx" ON "user_memory_contexts" USING btree ("userMemoryId");--> statement-breakpoint
CREATE INDEX "user_memory_contexts_user_id_last_evidence_at_idx" ON "user_memory_contexts" USING btree ("userId","lastEvidenceAt");--> statement-breakpoint
CREATE INDEX "user_memory_dossiers_summary_vector_idx" ON "user_memory_dossiers" USING hnsw ("summaryVector" vector_cosine_ops);--> statement-breakpoint
CREATE INDEX "user_memory_dossiers_context_id_idx" ON "user_memory_dossiers" USING btree ("contextId");--> statement-breakpoint
CREATE INDEX "user_memory_dossiers_user_id_last_evidence_at_idx" ON "user_memory_dossiers" USING btree ("userId","lastEvidenceAt");--> statement-breakpoint
CREATE INDEX "user_memory_dossiers_user_memory_id_idx" ON "user_memory_dossiers" USING btree ("userMemoryId");--> statement-breakpoint
CREATE INDEX "user_memory_dossiers_agent_id_idx" ON "user_memory_dossiers" USING btree ("agentId");--> statement-breakpoint
CREATE UNIQUE INDEX "user_memory_edges_source_target_relation_unique" ON "user_memory_edges" USING btree ("sourceMemoryId","targetMemoryId","relation");--> statement-breakpoint
CREATE INDEX "user_memory_edges_target_memory_id_relation_idx" ON "user_memory_edges" USING btree ("targetMemoryId","relation");--> statement-breakpoint
CREATE INDEX "user_memory_edges_user_id_relation_idx" ON "user_memory_edges" USING btree ("userId","relation");--> statement-breakpoint
CREATE INDEX "user_memory_entities_description_vector_idx" ON "user_memory_entities" USING hnsw ("descriptionVector" vector_cosine_ops);--> statement-breakpoint
CREATE INDEX "user_memory_entities_user_id_idx" ON "user_memory_entities" USING btree ("userId");--> statement-breakpoint
CREATE INDEX "user_memory_entities_parent_entity_id_idx" ON "user_memory_entities" USING btree ("parentEntityId");--> statement-breakpoint
CREATE INDEX "user_memory_entities_user_memory_id_idx" ON "user_memory_entities" USING btree ("userMemoryId");--> statement-breakpoint
CREATE INDEX "user_memory_entities_agent_id_idx" ON "user_memory_entities" USING btree ("agentId");--> statement-breakpoint
CREATE UNIQUE INDEX "user_memory_entities_user_id_self_unique" ON "user_memory_entities" USING btree ("userId") WHERE "user_memory_entities"."isSelf";--> statement-breakpoint
CREATE UNIQUE INDEX "user_memory_entity_names_entity_id_normalized_unique" ON "user_memory_entity_names" USING btree ("entityId","normalized");--> statement-breakpoint
CREATE INDEX "user_memory_entity_names_user_id_normalized_idx" ON "user_memory_entity_names" USING btree ("userId","normalized");--> statement-breakpoint
CREATE INDEX "user_memory_identities_description_vector_idx" ON "user_memory_identities" USING hnsw ("descriptionVector" vector_cosine_ops);--> statement-breakpoint
CREATE INDEX "user_memory_identities_type_idx" ON "user_memory_identities" USING btree ("type");--> statement-breakpoint
CREATE INDEX "user_memory_identities_user_id_idx" ON "user_memory_identities" USING btree ("userId");--> statement-breakpoint
CREATE INDEX "user_memory_identities_user_memory_id_idx" ON "user_memory_identities" USING btree ("userMemoryId");--> statement-breakpoint
CREATE INDEX "user_memory_identities_entity_id_idx" ON "user_memory_identities" USING btree ("entityId");--> statement-breakpoint
CREATE INDEX "user_memory_preferences_conclusion_directives_vector_idx" ON "user_memory_preferences" USING hnsw ("conclusionDirectivesVector" vector_cosine_ops);--> statement-breakpoint
CREATE INDEX "user_memory_preferences_user_id_idx" ON "user_memory_preferences" USING btree ("userId");--> statement-breakpoint
CREATE INDEX "user_memory_preferences_user_memory_id_idx" ON "user_memory_preferences" USING btree ("userMemoryId");--> statement-breakpoint
CREATE INDEX "user_memory_preferences_holder_entity_id_idx" ON "user_memory_preferences" USING btree ("holderEntityId");--> statement-breakpoint
CREATE INDEX "user_memory_preferences_applies_to_entity_id_idx" ON "user_memory_preferences" USING btree ("appliesToEntityId");