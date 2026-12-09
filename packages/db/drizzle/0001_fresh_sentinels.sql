CREATE TABLE "user_memories" (
	"id" text PRIMARY KEY NOT NULL,
	"userId" text NOT NULL,
	"memoryCategory" varchar,
	"memoryLayer" varchar,
	"memoryType" varchar,
	"metadata" jsonb,
	"tags" text[],
	"title" varchar,
	"summary" text,
	"summaryVector" vector(1024),
	"details" text,
	"detailsVector" vector(1024),
	"status" varchar,
	"state" text,
	"userLocked" boolean DEFAULT false NOT NULL,
	"accessedCount" integer DEFAULT 0 NOT NULL,
	"lastAccessedAt" timestamp with time zone,
	"capturedAt" timestamp with time zone DEFAULT now() NOT NULL,
	"deletedAt" timestamp with time zone,
	"isDeleted" boolean,
	"accessedAt" timestamp with time zone DEFAULT now() NOT NULL,
	"createdAt" timestamp with time zone DEFAULT now() NOT NULL,
	"updatedAt" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "user_memory_operations" (
	"id" text PRIMARY KEY NOT NULL,
	"userId" text NOT NULL,
	"metadata" jsonb,
	"op" text NOT NULL,
	"actor" text NOT NULL,
	"targets" jsonb,
	"before" jsonb,
	"after" jsonb,
	"confidence" real,
	"reason" text,
	"gate" varchar,
	"state" text DEFAULT 'pending' NOT NULL,
	"resolvedAt" timestamp with time zone,
	"accessedAt" timestamp with time zone DEFAULT now() NOT NULL,
	"createdAt" timestamp with time zone DEFAULT now() NOT NULL,
	"updatedAt" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "user_memories" ADD CONSTRAINT "user_memories_userId_users_id_fk" FOREIGN KEY ("userId") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "user_memory_operations" ADD CONSTRAINT "user_memory_operations_userId_users_id_fk" FOREIGN KEY ("userId") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "user_memories_user_id_idx" ON "user_memories" USING btree ("userId");--> statement-breakpoint
CREATE INDEX "user_memories_summary_vector_idx" ON "user_memories" USING hnsw ("summaryVector" vector_cosine_ops);--> statement-breakpoint
CREATE INDEX "user_memories_details_vector_idx" ON "user_memories" USING hnsw ("detailsVector" vector_cosine_ops);--> statement-breakpoint
CREATE INDEX "user_memory_operations_user_id_idx" ON "user_memory_operations" USING btree ("userId");--> statement-breakpoint
CREATE INDEX "user_memory_operations_state_idx" ON "user_memory_operations" USING btree ("state");