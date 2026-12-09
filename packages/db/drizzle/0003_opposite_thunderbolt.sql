CREATE TABLE "user_memory_persona_document_histories" (
	"id" text PRIMARY KEY NOT NULL,
	"userId" text,
	"personaId" text,
	"profile" varchar DEFAULT 'default' NOT NULL,
	"snapshotPersona" text,
	"snapshotTagline" text,
	"reasoning" text,
	"diffPersona" text,
	"diffTagline" text,
	"snapshot" text,
	"summary" text,
	"editedBy" varchar DEFAULT 'agent',
	"memoryIds" jsonb,
	"sourceIds" jsonb,
	"metadata" jsonb,
	"previousVersion" integer,
	"nextVersion" integer,
	"capturedAt" timestamp with time zone DEFAULT now() NOT NULL,
	"accessedAt" timestamp with time zone DEFAULT now() NOT NULL,
	"createdAt" timestamp with time zone DEFAULT now() NOT NULL,
	"updatedAt" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "user_memory_persona_documents" (
	"id" text PRIMARY KEY NOT NULL,
	"userId" text,
	"profile" varchar DEFAULT 'default' NOT NULL,
	"tagline" text,
	"persona" text,
	"memoryIds" jsonb,
	"sourceIds" jsonb,
	"metadata" jsonb,
	"version" integer DEFAULT 1 NOT NULL,
	"capturedAt" timestamp with time zone DEFAULT now() NOT NULL,
	"accessedAt" timestamp with time zone DEFAULT now() NOT NULL,
	"createdAt" timestamp with time zone DEFAULT now() NOT NULL,
	"updatedAt" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "user_memory_persona_document_histories" ADD CONSTRAINT "user_memory_persona_document_histories_userId_users_id_fk" FOREIGN KEY ("userId") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "user_memory_persona_document_histories" ADD CONSTRAINT "user_memory_persona_document_histories_personaId_user_memory_persona_documents_id_fk" FOREIGN KEY ("personaId") REFERENCES "public"."user_memory_persona_documents"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "user_memory_persona_documents" ADD CONSTRAINT "user_memory_persona_documents_userId_users_id_fk" FOREIGN KEY ("userId") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "user_memory_persona_document_histories_persona_id_idx" ON "user_memory_persona_document_histories" USING btree ("personaId");--> statement-breakpoint
CREATE INDEX "user_memory_persona_document_histories_user_id_idx" ON "user_memory_persona_document_histories" USING btree ("userId");--> statement-breakpoint
CREATE INDEX "user_memory_persona_document_histories_profile_idx" ON "user_memory_persona_document_histories" USING btree ("profile");--> statement-breakpoint
CREATE UNIQUE INDEX "user_memory_persona_documents_user_id_profile_unique" ON "user_memory_persona_documents" USING btree ("userId","profile");--> statement-breakpoint
CREATE INDEX "user_memory_persona_documents_user_id_idx" ON "user_memory_persona_documents" USING btree ("userId");