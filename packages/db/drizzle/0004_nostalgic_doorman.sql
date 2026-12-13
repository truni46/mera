CREATE TABLE "ai_providers" (
	"id" text PRIMARY KEY NOT NULL,
	"userId" text NOT NULL,
	"provider" text NOT NULL,
	"apiKeyEncrypted" text NOT NULL,
	"keyHint" text NOT NULL,
	"baseUrl" text,
	"accessedAt" timestamp with time zone DEFAULT now() NOT NULL,
	"createdAt" timestamp with time zone DEFAULT now() NOT NULL,
	"updatedAt" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "ai_providers" ADD CONSTRAINT "ai_providers_userId_users_id_fk" FOREIGN KEY ("userId") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "ai_providers_user_id_idx" ON "ai_providers" USING btree ("userId");--> statement-breakpoint
CREATE UNIQUE INDEX "ai_providers_user_provider_unique" ON "ai_providers" USING btree ("userId","provider");