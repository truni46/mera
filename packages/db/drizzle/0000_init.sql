CREATE EXTENSION IF NOT EXISTS vector;
--> statement-breakpoint
CREATE TABLE "user_settings" (
	"id" text PRIMARY KEY NOT NULL,
	"tts" jsonb,
	"hotkey" jsonb,
	"keyVaults" text,
	"general" jsonb,
	"languageModel" jsonb,
	"systemAgent" jsonb,
	"defaultAgent" jsonb,
	"memory" jsonb,
	"tool" jsonb,
	"image" jsonb,
	"notification" jsonb
);
--> statement-breakpoint
CREATE TABLE "users" (
	"id" text PRIMARY KEY NOT NULL,
	"email" text,
	"normalizedEmail" text,
	"emailVerified" boolean DEFAULT false NOT NULL,
	"username" text,
	"avatar" text,
	"phone" text,
	"firstName" text,
	"lastName" text,
	"fullName" text,
	"interests" varchar(64)[],
	"preference" jsonb,
	"onboarding" jsonb,
	"lastActiveAt" timestamp with time zone DEFAULT now() NOT NULL,
	"role" text,
	"banned" boolean DEFAULT false,
	"banReason" text,
	"banExpires" timestamp with time zone,
	"twoFactorEnabled" boolean DEFAULT false,
	"accessedAt" timestamp with time zone DEFAULT now() NOT NULL,
	"createdAt" timestamp with time zone DEFAULT now() NOT NULL,
	"updatedAt" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "users_email_unique" UNIQUE("email"),
	CONSTRAINT "users_normalizedEmail_unique" UNIQUE("normalizedEmail"),
	CONSTRAINT "users_username_unique" UNIQUE("username"),
	CONSTRAINT "users_phone_unique" UNIQUE("phone")
);
--> statement-breakpoint
CREATE TABLE "accounts" (
	"id" text PRIMARY KEY NOT NULL,
	"userId" text NOT NULL,
	"accountId" text NOT NULL,
	"providerId" text NOT NULL,
	"password" text,
	"accessToken" text,
	"refreshToken" text,
	"idToken" text,
	"accessTokenExpiresAt" timestamp,
	"refreshTokenExpiresAt" timestamp,
	"scope" text,
	"createdAt" timestamp DEFAULT now() NOT NULL,
	"updatedAt" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "auth_sessions" (
	"id" text PRIMARY KEY NOT NULL,
	"token" text NOT NULL,
	"userId" text NOT NULL,
	"expiresAt" timestamp NOT NULL,
	"ipAddress" text,
	"userAgent" text,
	"impersonatedBy" text,
	"createdAt" timestamp DEFAULT now() NOT NULL,
	"updatedAt" timestamp DEFAULT now() NOT NULL,
	CONSTRAINT "auth_sessions_token_unique" UNIQUE("token")
);
--> statement-breakpoint
CREATE TABLE "verifications" (
	"id" text PRIMARY KEY NOT NULL,
	"identifier" text NOT NULL,
	"value" text NOT NULL,
	"expiresAt" timestamp NOT NULL,
	"createdAt" timestamp DEFAULT now() NOT NULL,
	"updatedAt" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "api_keys" (
	"id" text PRIMARY KEY NOT NULL,
	"name" varchar(256) NOT NULL,
	"key" varchar(256) NOT NULL,
	"keyHash" varchar(128),
	"enabled" boolean DEFAULT true,
	"scopes" jsonb,
	"expiresAt" timestamp with time zone,
	"lastUsedAt" timestamp with time zone,
	"userId" text NOT NULL,
	"accessedAt" timestamp with time zone DEFAULT now() NOT NULL,
	"createdAt" timestamp with time zone DEFAULT now() NOT NULL,
	"updatedAt" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "api_keys_key_unique" UNIQUE("key"),
	CONSTRAINT "api_keys_keyHash_unique" UNIQUE("keyHash")
);
--> statement-breakpoint
CREATE TABLE "agents" (
	"id" text PRIMARY KEY NOT NULL,
	"slug" varchar(100),
	"title" varchar(255),
	"name" varchar(255),
	"description" varchar(1000),
	"tags" jsonb DEFAULT '[]'::jsonb,
	"avatar" text,
	"backgroundColor" text,
	"metadata" jsonb,
	"profile" jsonb,
	"plugins" jsonb,
	"agencyConfig" jsonb,
	"chatConfig" jsonb,
	"fewShots" jsonb,
	"model" text,
	"provider" text,
	"params" jsonb DEFAULT '{}'::jsonb,
	"systemRole" text,
	"tts" jsonb,
	"virtual" boolean DEFAULT false,
	"pinned" boolean,
	"openingMessage" text,
	"openingQuestions" text[] DEFAULT '{}',
	"userId" text NOT NULL,
	"visibility" text DEFAULT 'public' NOT NULL,
	"deletedAt" timestamp with time zone,
	"isDeleted" boolean,
	"accessedAt" timestamp with time zone DEFAULT now() NOT NULL,
	"createdAt" timestamp with time zone DEFAULT now() NOT NULL,
	"updatedAt" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "agents_files" (
	"fileId" text NOT NULL,
	"agentId" text NOT NULL,
	"enabled" boolean DEFAULT true,
	"userId" text NOT NULL,
	"accessedAt" timestamp with time zone DEFAULT now() NOT NULL,
	"createdAt" timestamp with time zone DEFAULT now() NOT NULL,
	"updatedAt" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "agents_files_fileId_agentId_pk" PRIMARY KEY("fileId","agentId")
);
--> statement-breakpoint
CREATE TABLE "agents_knowledge_bases" (
	"agentId" text NOT NULL,
	"knowledgeBaseId" text NOT NULL,
	"userId" text NOT NULL,
	"enabled" boolean DEFAULT true,
	"accessedAt" timestamp with time zone DEFAULT now() NOT NULL,
	"createdAt" timestamp with time zone DEFAULT now() NOT NULL,
	"updatedAt" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "agents_knowledge_bases_agentId_knowledgeBaseId_pk" PRIMARY KEY("agentId","knowledgeBaseId")
);
--> statement-breakpoint
CREATE TABLE "conversation_documents" (
	"conversationId" text NOT NULL,
	"documentId" text NOT NULL,
	"userId" text NOT NULL,
	"createdAt" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "conversation_documents_conversationId_documentId_pk" PRIMARY KEY("conversationId","documentId")
);
--> statement-breakpoint
CREATE TABLE "conversations" (
	"id" text PRIMARY KEY NOT NULL,
	"title" text,
	"favorite" boolean DEFAULT false,
	"agentId" text,
	"userId" text NOT NULL,
	"description" text,
	"historySummary" text,
	"metadata" jsonb,
	"trigger" text,
	"mode" text,
	"status" text,
	"completedAt" timestamp with time zone,
	"model" text,
	"provider" text,
	"totalCost" numeric(20, 6),
	"totalInputTokens" bigint,
	"totalOutputTokens" bigint,
	"totalTokens" bigint,
	"cost" jsonb,
	"usage" jsonb,
	"deletedAt" timestamp with time zone,
	"isDeleted" boolean,
	"accessedAt" timestamp with time zone DEFAULT now() NOT NULL,
	"createdAt" timestamp with time zone DEFAULT now() NOT NULL,
	"updatedAt" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "message_plugins" (
	"id" text PRIMARY KEY NOT NULL,
	"toolCallId" text,
	"type" text DEFAULT 'default',
	"intervention" jsonb,
	"apiName" text,
	"arguments" text,
	"identifier" text,
	"state" jsonb,
	"error" jsonb,
	"userId" text NOT NULL
);
--> statement-breakpoint
CREATE TABLE "message_translates" (
	"id" text PRIMARY KEY NOT NULL,
	"content" text,
	"from" text,
	"to" text,
	"userId" text NOT NULL
);
--> statement-breakpoint
CREATE TABLE "messages" (
	"id" text PRIMARY KEY NOT NULL,
	"role" varchar(255) NOT NULL,
	"content" text,
	"editorData" jsonb,
	"summary" text,
	"reasoning" jsonb,
	"search" jsonb,
	"metadata" jsonb,
	"usage" jsonb,
	"model" text,
	"provider" text,
	"favorite" boolean DEFAULT false,
	"error" jsonb,
	"tools" jsonb,
	"traceId" text,
	"observationId" text,
	"userId" text NOT NULL,
	"conversationId" text NOT NULL,
	"parentId" text,
	"agentId" text,
	"targetId" text,
	"deletedAt" timestamp with time zone,
	"isDeleted" boolean,
	"accessedAt" timestamp with time zone DEFAULT now() NOT NULL,
	"createdAt" timestamp with time zone DEFAULT now() NOT NULL,
	"updatedAt" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "messages_files" (
	"fileId" text NOT NULL,
	"messageId" text NOT NULL,
	"userId" text NOT NULL,
	CONSTRAINT "messages_files_fileId_messageId_pk" PRIMARY KEY("fileId","messageId")
);
--> statement-breakpoint
CREATE TABLE "documents" (
	"id" varchar(255) PRIMARY KEY NOT NULL,
	"title" text,
	"description" text,
	"content" text,
	"fileType" varchar(255) NOT NULL,
	"filename" text,
	"totalCharCount" integer NOT NULL,
	"totalLineCount" integer NOT NULL,
	"metadata" jsonb,
	"pages" jsonb,
	"sourceType" text NOT NULL,
	"source" text NOT NULL,
	"fileId" text,
	"knowledgeBaseId" text,
	"parentId" varchar(255),
	"userId" text NOT NULL,
	"editorData" jsonb,
	"slug" varchar(255),
	"visibility" text DEFAULT 'public' NOT NULL,
	"deletedAt" timestamp with time zone,
	"isDeleted" boolean,
	"accessedAt" timestamp with time zone DEFAULT now() NOT NULL,
	"createdAt" timestamp with time zone DEFAULT now() NOT NULL,
	"updatedAt" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "files" (
	"id" text PRIMARY KEY NOT NULL,
	"userId" text NOT NULL,
	"fileType" varchar(255) NOT NULL,
	"fileHash" varchar(64),
	"name" text NOT NULL,
	"size" integer NOT NULL,
	"url" text NOT NULL,
	"source" text,
	"parentId" varchar(255),
	"metadata" jsonb,
	"chunkTaskId" uuid,
	"embeddingTaskId" uuid,
	"visibility" text DEFAULT 'public' NOT NULL,
	"deletedAt" timestamp with time zone,
	"isDeleted" boolean,
	"accessedAt" timestamp with time zone DEFAULT now() NOT NULL,
	"createdAt" timestamp with time zone DEFAULT now() NOT NULL,
	"updatedAt" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "global_files" (
	"hashId" varchar(64) PRIMARY KEY NOT NULL,
	"fileType" varchar(255) NOT NULL,
	"size" integer NOT NULL,
	"url" text NOT NULL,
	"metadata" jsonb,
	"creator" text NOT NULL,
	"createdAt" timestamp with time zone DEFAULT now() NOT NULL,
	"accessedAt" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "knowledge_base_files" (
	"knowledgeBaseId" text NOT NULL,
	"fileId" text NOT NULL,
	"userId" text NOT NULL,
	"createdAt" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "knowledge_base_files_knowledgeBaseId_fileId_pk" PRIMARY KEY("knowledgeBaseId","fileId")
);
--> statement-breakpoint
CREATE TABLE "knowledge_bases" (
	"id" text PRIMARY KEY NOT NULL,
	"name" text NOT NULL,
	"description" text,
	"avatar" text,
	"type" text,
	"isPublic" boolean DEFAULT false,
	"settings" jsonb,
	"userId" text NOT NULL,
	"visibility" text DEFAULT 'public' NOT NULL,
	"deletedAt" timestamp with time zone,
	"isDeleted" boolean,
	"accessedAt" timestamp with time zone DEFAULT now() NOT NULL,
	"createdAt" timestamp with time zone DEFAULT now() NOT NULL,
	"updatedAt" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "chunks" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"text" text,
	"abstract" text,
	"metadata" jsonb,
	"index" integer,
	"type" varchar,
	"userId" text,
	"accessedAt" timestamp with time zone DEFAULT now() NOT NULL,
	"createdAt" timestamp with time zone DEFAULT now() NOT NULL,
	"updatedAt" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "document_chunks" (
	"documentId" varchar(255) NOT NULL,
	"chunkId" uuid NOT NULL,
	"pageIndex" integer,
	"userId" text NOT NULL,
	"createdAt" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "document_chunks_documentId_chunkId_pk" PRIMARY KEY("documentId","chunkId")
);
--> statement-breakpoint
CREATE TABLE "embeddings" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"chunkId" uuid,
	"embeddings" vector(1024),
	"model" text,
	"userId" text,
	CONSTRAINT "embeddings_chunkId_unique" UNIQUE("chunkId")
);
--> statement-breakpoint
CREATE TABLE "async_tasks" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"type" text,
	"status" text,
	"error" jsonb,
	"inferenceId" text,
	"duration" integer,
	"parentId" uuid,
	"metadata" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"userId" text NOT NULL,
	"accessedAt" timestamp with time zone DEFAULT now() NOT NULL,
	"createdAt" timestamp with time zone DEFAULT now() NOT NULL,
	"updatedAt" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "user_settings" ADD CONSTRAINT "user_settings_id_users_id_fk" FOREIGN KEY ("id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "accounts" ADD CONSTRAINT "accounts_userId_users_id_fk" FOREIGN KEY ("userId") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "auth_sessions" ADD CONSTRAINT "auth_sessions_userId_users_id_fk" FOREIGN KEY ("userId") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "api_keys" ADD CONSTRAINT "api_keys_userId_users_id_fk" FOREIGN KEY ("userId") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "agents" ADD CONSTRAINT "agents_userId_users_id_fk" FOREIGN KEY ("userId") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "agents_files" ADD CONSTRAINT "agents_files_fileId_files_id_fk" FOREIGN KEY ("fileId") REFERENCES "public"."files"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "agents_files" ADD CONSTRAINT "agents_files_agentId_agents_id_fk" FOREIGN KEY ("agentId") REFERENCES "public"."agents"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "agents_files" ADD CONSTRAINT "agents_files_userId_users_id_fk" FOREIGN KEY ("userId") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "agents_knowledge_bases" ADD CONSTRAINT "agents_knowledge_bases_agentId_agents_id_fk" FOREIGN KEY ("agentId") REFERENCES "public"."agents"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "agents_knowledge_bases" ADD CONSTRAINT "agents_knowledge_bases_knowledgeBaseId_knowledge_bases_id_fk" FOREIGN KEY ("knowledgeBaseId") REFERENCES "public"."knowledge_bases"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "agents_knowledge_bases" ADD CONSTRAINT "agents_knowledge_bases_userId_users_id_fk" FOREIGN KEY ("userId") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "conversation_documents" ADD CONSTRAINT "conversation_documents_conversationId_conversations_id_fk" FOREIGN KEY ("conversationId") REFERENCES "public"."conversations"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "conversation_documents" ADD CONSTRAINT "conversation_documents_documentId_documents_id_fk" FOREIGN KEY ("documentId") REFERENCES "public"."documents"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "conversation_documents" ADD CONSTRAINT "conversation_documents_userId_users_id_fk" FOREIGN KEY ("userId") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "conversations" ADD CONSTRAINT "conversations_agentId_agents_id_fk" FOREIGN KEY ("agentId") REFERENCES "public"."agents"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "conversations" ADD CONSTRAINT "conversations_userId_users_id_fk" FOREIGN KEY ("userId") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "message_plugins" ADD CONSTRAINT "message_plugins_id_messages_id_fk" FOREIGN KEY ("id") REFERENCES "public"."messages"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "message_plugins" ADD CONSTRAINT "message_plugins_userId_users_id_fk" FOREIGN KEY ("userId") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "message_translates" ADD CONSTRAINT "message_translates_id_messages_id_fk" FOREIGN KEY ("id") REFERENCES "public"."messages"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "message_translates" ADD CONSTRAINT "message_translates_userId_users_id_fk" FOREIGN KEY ("userId") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "messages" ADD CONSTRAINT "messages_userId_users_id_fk" FOREIGN KEY ("userId") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "messages" ADD CONSTRAINT "messages_conversationId_conversations_id_fk" FOREIGN KEY ("conversationId") REFERENCES "public"."conversations"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "messages" ADD CONSTRAINT "messages_parentId_messages_id_fk" FOREIGN KEY ("parentId") REFERENCES "public"."messages"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "messages" ADD CONSTRAINT "messages_agentId_agents_id_fk" FOREIGN KEY ("agentId") REFERENCES "public"."agents"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "messages_files" ADD CONSTRAINT "messages_files_fileId_files_id_fk" FOREIGN KEY ("fileId") REFERENCES "public"."files"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "messages_files" ADD CONSTRAINT "messages_files_messageId_messages_id_fk" FOREIGN KEY ("messageId") REFERENCES "public"."messages"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "messages_files" ADD CONSTRAINT "messages_files_userId_users_id_fk" FOREIGN KEY ("userId") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "documents" ADD CONSTRAINT "documents_fileId_files_id_fk" FOREIGN KEY ("fileId") REFERENCES "public"."files"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "documents" ADD CONSTRAINT "documents_knowledgeBaseId_knowledge_bases_id_fk" FOREIGN KEY ("knowledgeBaseId") REFERENCES "public"."knowledge_bases"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "documents" ADD CONSTRAINT "documents_parentId_documents_id_fk" FOREIGN KEY ("parentId") REFERENCES "public"."documents"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "documents" ADD CONSTRAINT "documents_userId_users_id_fk" FOREIGN KEY ("userId") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "files" ADD CONSTRAINT "files_userId_users_id_fk" FOREIGN KEY ("userId") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "files" ADD CONSTRAINT "files_fileHash_global_files_hashId_fk" FOREIGN KEY ("fileHash") REFERENCES "public"."global_files"("hashId") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "files" ADD CONSTRAINT "files_parentId_documents_id_fk" FOREIGN KEY ("parentId") REFERENCES "public"."documents"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "files" ADD CONSTRAINT "files_chunkTaskId_async_tasks_id_fk" FOREIGN KEY ("chunkTaskId") REFERENCES "public"."async_tasks"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "files" ADD CONSTRAINT "files_embeddingTaskId_async_tasks_id_fk" FOREIGN KEY ("embeddingTaskId") REFERENCES "public"."async_tasks"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "global_files" ADD CONSTRAINT "global_files_creator_users_id_fk" FOREIGN KEY ("creator") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "knowledge_base_files" ADD CONSTRAINT "knowledge_base_files_knowledgeBaseId_knowledge_bases_id_fk" FOREIGN KEY ("knowledgeBaseId") REFERENCES "public"."knowledge_bases"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "knowledge_base_files" ADD CONSTRAINT "knowledge_base_files_fileId_files_id_fk" FOREIGN KEY ("fileId") REFERENCES "public"."files"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "knowledge_base_files" ADD CONSTRAINT "knowledge_base_files_userId_users_id_fk" FOREIGN KEY ("userId") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "knowledge_bases" ADD CONSTRAINT "knowledge_bases_userId_users_id_fk" FOREIGN KEY ("userId") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "chunks" ADD CONSTRAINT "chunks_userId_users_id_fk" FOREIGN KEY ("userId") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "document_chunks" ADD CONSTRAINT "document_chunks_documentId_documents_id_fk" FOREIGN KEY ("documentId") REFERENCES "public"."documents"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "document_chunks" ADD CONSTRAINT "document_chunks_chunkId_chunks_id_fk" FOREIGN KEY ("chunkId") REFERENCES "public"."chunks"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "document_chunks" ADD CONSTRAINT "document_chunks_userId_users_id_fk" FOREIGN KEY ("userId") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "embeddings" ADD CONSTRAINT "embeddings_chunkId_chunks_id_fk" FOREIGN KEY ("chunkId") REFERENCES "public"."chunks"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "embeddings" ADD CONSTRAINT "embeddings_userId_users_id_fk" FOREIGN KEY ("userId") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "async_tasks" ADD CONSTRAINT "async_tasks_userId_users_id_fk" FOREIGN KEY ("userId") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "users_email_idx" ON "users" USING btree ("email");--> statement-breakpoint
CREATE INDEX "users_username_idx" ON "users" USING btree ("username");--> statement-breakpoint
CREATE INDEX "users_created_at_idx" ON "users" USING btree ("createdAt");--> statement-breakpoint
CREATE INDEX "accounts_user_id_idx" ON "accounts" USING btree ("userId");--> statement-breakpoint
CREATE INDEX "auth_sessions_user_id_idx" ON "auth_sessions" USING btree ("userId");--> statement-breakpoint
CREATE INDEX "verifications_identifier_idx" ON "verifications" USING btree ("identifier");--> statement-breakpoint
CREATE INDEX "api_keys_user_id_idx" ON "api_keys" USING btree ("userId");--> statement-breakpoint
CREATE INDEX "agents_user_id_idx" ON "agents" USING btree ("userId");--> statement-breakpoint
CREATE INDEX "agents_title_idx" ON "agents" USING btree ("title");--> statement-breakpoint
CREATE UNIQUE INDEX "agents_slug_user_id_unique" ON "agents" USING btree ("slug","userId");--> statement-breakpoint
CREATE INDEX "agents_files_user_id_idx" ON "agents_files" USING btree ("userId");--> statement-breakpoint
CREATE INDEX "agents_knowledge_bases_user_id_idx" ON "agents_knowledge_bases" USING btree ("userId");--> statement-breakpoint
CREATE INDEX "conversation_documents_user_id_idx" ON "conversation_documents" USING btree ("userId");--> statement-breakpoint
CREATE INDEX "conversations_user_id_idx" ON "conversations" USING btree ("userId");--> statement-breakpoint
CREATE INDEX "conversations_agent_id_idx" ON "conversations" USING btree ("agentId");--> statement-breakpoint
CREATE INDEX "conversations_status_idx" ON "conversations" USING btree ("status");--> statement-breakpoint
CREATE INDEX "message_plugins_tool_call_id_idx" ON "message_plugins" USING btree ("toolCallId");--> statement-breakpoint
CREATE INDEX "messages_conversation_id_idx" ON "messages" USING btree ("conversationId");--> statement-breakpoint
CREATE INDEX "messages_conversation_id_updated_at_idx" ON "messages" USING btree ("conversationId","updatedAt");--> statement-breakpoint
CREATE INDEX "messages_user_id_idx" ON "messages" USING btree ("userId");--> statement-breakpoint
CREATE INDEX "messages_parent_id_idx" ON "messages" USING btree ("parentId");--> statement-breakpoint
CREATE INDEX "messages_agent_id_idx" ON "messages" USING btree ("agentId");--> statement-breakpoint
CREATE INDEX "messages_files_message_id_idx" ON "messages_files" USING btree ("messageId");--> statement-breakpoint
CREATE INDEX "documents_source_idx" ON "documents" USING btree ("source");--> statement-breakpoint
CREATE INDEX "documents_file_type_idx" ON "documents" USING btree ("fileType");--> statement-breakpoint
CREATE INDEX "documents_source_type_idx" ON "documents" USING btree ("sourceType");--> statement-breakpoint
CREATE INDEX "documents_user_id_idx" ON "documents" USING btree ("userId");--> statement-breakpoint
CREATE INDEX "documents_file_id_idx" ON "documents" USING btree ("fileId");--> statement-breakpoint
CREATE INDEX "documents_parent_id_idx" ON "documents" USING btree ("parentId");--> statement-breakpoint
CREATE INDEX "documents_knowledge_base_id_idx" ON "documents" USING btree ("knowledgeBaseId");--> statement-breakpoint
CREATE INDEX "files_user_id_idx" ON "files" USING btree ("userId");--> statement-breakpoint
CREATE INDEX "files_hash_idx" ON "files" USING btree ("fileHash");--> statement-breakpoint
CREATE INDEX "files_parent_id_idx" ON "files" USING btree ("parentId");--> statement-breakpoint
CREATE INDEX "global_files_creator_idx" ON "global_files" USING btree ("creator");--> statement-breakpoint
CREATE INDEX "knowledge_base_files_user_id_idx" ON "knowledge_base_files" USING btree ("userId");--> statement-breakpoint
CREATE INDEX "knowledge_bases_user_id_idx" ON "knowledge_bases" USING btree ("userId");--> statement-breakpoint
CREATE INDEX "chunks_user_id_idx" ON "chunks" USING btree ("userId");--> statement-breakpoint
CREATE INDEX "document_chunks_chunk_id_idx" ON "document_chunks" USING btree ("chunkId");--> statement-breakpoint
CREATE INDEX "embeddings_chunk_id_idx" ON "embeddings" USING btree ("chunkId");--> statement-breakpoint
CREATE INDEX "async_tasks_user_id_idx" ON "async_tasks" USING btree ("userId");--> statement-breakpoint
CREATE INDEX "async_tasks_type_status_idx" ON "async_tasks" USING btree ("type","status");