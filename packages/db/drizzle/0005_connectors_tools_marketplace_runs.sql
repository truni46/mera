CREATE TABLE "connector_tools" (
	"id" text PRIMARY KEY NOT NULL,
	"connectorId" text NOT NULL,
	"toolName" text NOT NULL,
	"displayName" text,
	"description" text NOT NULL,
	"inputSchema" jsonb NOT NULL,
	"outputSchema" jsonb,
	"category" text NOT NULL,
	"permission" text DEFAULT 'needs_approval' NOT NULL,
	"metadata" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"syncedAt" timestamp with time zone DEFAULT now() NOT NULL,
	"accessedAt" timestamp with time zone DEFAULT now() NOT NULL,
	"createdAt" timestamp with time zone DEFAULT now() NOT NULL,
	"updatedAt" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "connectors" (
	"id" text PRIMARY KEY NOT NULL,
	"userId" text NOT NULL,
	"catalogId" text,
	"identifier" text NOT NULL,
	"name" text NOT NULL,
	"kind" text NOT NULL,
	"source" text NOT NULL,
	"config" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"authType" text NOT NULL,
	"authConfig" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"credentialsEncrypted" text,
	"tokenExpiresAt" timestamp with time zone,
	"refreshState" jsonb,
	"status" text DEFAULT 'pending_auth' NOT NULL,
	"enabled" boolean DEFAULT true NOT NULL,
	"lastError" text,
	"lastSyncedAt" timestamp with time zone,
	"accessedAt" timestamp with time zone DEFAULT now() NOT NULL,
	"createdAt" timestamp with time zone DEFAULT now() NOT NULL,
	"updatedAt" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "oauth_clients" (
	"id" text PRIMARY KEY NOT NULL,
	"userId" text NOT NULL,
	"provider" text NOT NULL,
	"clientId" text NOT NULL,
	"clientSecretEncrypted" text NOT NULL,
	"metadata" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"accessedAt" timestamp with time zone DEFAULT now() NOT NULL,
	"createdAt" timestamp with time zone DEFAULT now() NOT NULL,
	"updatedAt" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "oauth_states" (
	"state" text PRIMARY KEY NOT NULL,
	"userId" text NOT NULL,
	"connectorId" text,
	"flow" text NOT NULL,
	"codeVerifier" text,
	"returnTo" text,
	"expiresAt" timestamp with time zone NOT NULL,
	"consumedAt" timestamp with time zone,
	"accessedAt" timestamp with time zone DEFAULT now() NOT NULL,
	"createdAt" timestamp with time zone DEFAULT now() NOT NULL,
	"updatedAt" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "marketplace_servers" (
	"name" text PRIMARY KEY NOT NULL,
	"version" text NOT NULL,
	"title" text,
	"description" text,
	"iconUrl" text,
	"homepage" text,
	"repoUrl" text,
	"remotes" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"packages" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"categories" text[] DEFAULT '{}' NOT NULL,
	"status" text DEFAULT 'active' NOT NULL,
	"registryUpdatedAt" timestamp with time zone,
	"syncedAt" timestamp with time zone DEFAULT now() NOT NULL,
	"accessedAt" timestamp with time zone DEFAULT now() NOT NULL,
	"createdAt" timestamp with time zone DEFAULT now() NOT NULL,
	"updatedAt" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "agent_runs" (
	"id" text PRIMARY KEY NOT NULL,
	"userId" text NOT NULL,
	"conversationId" text NOT NULL,
	"agentId" text,
	"status" text DEFAULT 'waiting_for_human' NOT NULL,
	"state" jsonb NOT NULL,
	"pendingRequest" jsonb,
	"expiresAt" timestamp with time zone NOT NULL,
	"accessedAt" timestamp with time zone DEFAULT now() NOT NULL,
	"createdAt" timestamp with time zone DEFAULT now() NOT NULL,
	"updatedAt" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "connector_tools" ADD CONSTRAINT "connector_tools_connectorId_connectors_id_fk" FOREIGN KEY ("connectorId") REFERENCES "public"."connectors"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "connectors" ADD CONSTRAINT "connectors_userId_users_id_fk" FOREIGN KEY ("userId") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "oauth_clients" ADD CONSTRAINT "oauth_clients_userId_users_id_fk" FOREIGN KEY ("userId") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "oauth_states" ADD CONSTRAINT "oauth_states_userId_users_id_fk" FOREIGN KEY ("userId") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "oauth_states" ADD CONSTRAINT "oauth_states_connectorId_connectors_id_fk" FOREIGN KEY ("connectorId") REFERENCES "public"."connectors"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "agent_runs" ADD CONSTRAINT "agent_runs_userId_users_id_fk" FOREIGN KEY ("userId") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "agent_runs" ADD CONSTRAINT "agent_runs_conversationId_conversations_id_fk" FOREIGN KEY ("conversationId") REFERENCES "public"."conversations"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "connector_tools_connector_id_idx" ON "connector_tools" USING btree ("connectorId");--> statement-breakpoint
CREATE UNIQUE INDEX "connector_tools_connector_tool_unique" ON "connector_tools" USING btree ("connectorId","toolName");--> statement-breakpoint
CREATE INDEX "connectors_user_id_idx" ON "connectors" USING btree ("userId");--> statement-breakpoint
CREATE INDEX "connectors_token_expires_at_idx" ON "connectors" USING btree ("tokenExpiresAt");--> statement-breakpoint
CREATE UNIQUE INDEX "connectors_user_identifier_unique" ON "connectors" USING btree ("userId","identifier");--> statement-breakpoint
CREATE INDEX "oauth_clients_user_id_idx" ON "oauth_clients" USING btree ("userId");--> statement-breakpoint
CREATE UNIQUE INDEX "oauth_clients_user_provider_unique" ON "oauth_clients" USING btree ("userId","provider");--> statement-breakpoint
CREATE INDEX "oauth_states_user_id_idx" ON "oauth_states" USING btree ("userId");--> statement-breakpoint
CREATE INDEX "oauth_states_expires_at_idx" ON "oauth_states" USING btree ("expiresAt");--> statement-breakpoint
CREATE INDEX "marketplace_servers_status_idx" ON "marketplace_servers" USING btree ("status");--> statement-breakpoint
CREATE INDEX "marketplace_servers_synced_at_idx" ON "marketplace_servers" USING btree ("syncedAt");--> statement-breakpoint
CREATE INDEX "agent_runs_user_conversation_idx" ON "agent_runs" USING btree ("userId","conversationId");--> statement-breakpoint
CREATE INDEX "agent_runs_status_idx" ON "agent_runs" USING btree ("status");--> statement-breakpoint
CREATE INDEX "agent_runs_expires_at_idx" ON "agent_runs" USING btree ("expiresAt");