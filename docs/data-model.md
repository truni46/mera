# Data model proposal (schema) — learning from LobeHub

> Status: **decided: D1 camelCase, D2 `conversations`, D3 drop workspace, schema filename `schemas/<entity>.ts`.** Source: LobeHub's actual schema
> (`lobehub/lobehub`, `canary`, `packages/database/src/schemas/`), trimmed to what Mera doesn't need yet.

## 1. How LobeHub does schema (worth learning from)

1. **Drizzle `pgTable` is the source of truth for the DB.** Each `schemas/<entity>.ts` file declares tables + indexes + FKs.
2. **Zod generated from Drizzle via `drizzle-zod`**:
   - `createInsertSchema(table)` → schema for inserts.
   - `createUpdateSchema(table)` → schema for updates (partial, safe with Zod 4).
   - Don't hand-write zod that duplicates columns.
3. **Enums declared once as a `const` array**, used for **both** the column (`text('type', { enum })`) **and** zod (`z.enum(...)`) so they don't drift:
   ```ts
   export const SESSION_TYPE = ['agent', 'group'] as const;
   type: text('type', { enum: SESSION_TYPE }).default('agent'),
   ```
4. **Override zod when needed** (jsonb with its own schema, enums "polluted" by Zod 4 inference):
   ```ts
   export const insertAgentSchema = createInsertSchema(agents, {
     chatConfig: AgentChatConfigSchema.nullish(),
     visibility: z.enum(AGENT_VISIBILITY).optional(),
   });
   ```
5. **Wire/domain zod separated from DB zod** — DB zod in `@mera/db`, boundary contracts in `@mera/types`.
6. **Shared helpers** (`_helpers.ts`): `timestamps` (accessedAt/createdAt/updatedAt), `softDeleteColumns` (deletedAt/isDeleted), `amountNumeric` (numeric 20,6 → number).
7. **Conventions for every table**: has `userId` (FK cascade), `clientId` (offline sync, unique with userId), timestamps; user-content tables have soft-delete.
8. **Short file names, one entity per file**; `index.ts` re-exports.

## 2. Conventions to decide first (block implementation)

| # | Issue | LobeHub | Mera current (`backend/src/modules/*/model.ts`) | Proposal |
|---|---|---|---|---|
| D1 | **DB column naming** | `snake_case` (`user_id`, `agent_id`) | **camelCase quoted** (`"userId"`, `"agentId"`) — matches `CLAUDE.md` | Keep **camelCase** (matches the rule + existing code). Learn LobeHub's *shape*, don't imitate its naming. |
| D2 | **Conversation unit** | `topics` (agent-native); `sessions` **deprecated** | `conversations` (+ `messages`) | Keep Mera's name **`conversations`**, modeled after LobeHub's `topics` (with `agentId`). |
| D3 | **Workspace/org** | Present (`workspace_id` everywhere) | None | **Drop** for v1 (single-tenant per user) — decided; add later if needed. |
| D4 | **Better Auth session** | Uses `auth_sessions` to avoid clashing with domain `sessions` | None yet | Give auth tables clear names (`authSession`/`account`/`verification`). |
| D5 | **Thread (branching)** | Has `threads` | No | **Deferred** (not needed in v1; `parentId` on messages is enough for now). |

## 3. Proposed schema (core tables)

Type notation follows Drizzle. Shared columns `id/createdAt/updatedAt/accessedAt/deletedAt/isDeleted/userId/clientId` are stated once at the top, not repeated.

### 3.1 User & auth

**`users`** — merges profile + Better Auth fields:
`id` (text PK), `email` (unique), `normalizedEmail` (unique), `emailVerified` (bool, for Better Auth), `username` (unique), `avatar`, `phone` (unique), `firstName`, `lastName`, `fullName`, `interests` (varchar[64][]), `preference` (jsonb, default `DEFAULT_PREFERENCE`), `onboarding` (jsonb), `lastActiveAt` (timestamptz), `role` (Better Auth admin), `banned` (bool), `banReason`, `banExpires`, `twoFactorEnabled` (bool) + `timestamps`.
> Removed compared to LobeHub: `clerkCreatedAt`, `isOnboarded` (deprecated), `agentOnboarding`, `phoneNumberVerified` (keep if 2FA/phone).

**`userSettings`** — 1-1 with user (`id` = FK users):
`tts`, `hotkey`, `keyVaults` (text), `general`, `languageModel`, `systemAgent`, `defaultAgent`, `memory`, `tool`, `image`, `notification` — all jsonb.

**`aiProviders`** — BYOK: one credential per (user, provider) pair:
`id`, `userId` (FK cascade), `provider`, `apiKeyEncrypted` (AES-256-GCM, `iv.tag.ciphertext` format), `keyHint` (last 4 characters, to display back), `baseUrl` (nullable) + `timestamps`; unique `(userId, provider)`.
> Plain keys are never written to the DB. The encryption secret comes from `BYOK_SECRET`, falling back to `AUTH_SECRET` then `JWKS_KEY`.

**Better Auth** (per `betterAuth.ts`, tables renamed for clarity):
- `authSessions`: `id`, `token` (unique), `userId` (FK), `expiresAt`, `ipAddress`, `userAgent`, `impersonatedBy` + createdAt/updatedAt.
- `accounts`: `id`, `userId` (FK), `accountId`, `providerId`, `password`, `accessToken`, `refreshToken` (+expires), `idToken`, `scope` + timestamps.
- `verifications`: `id`, `identifier`, `value`, `expiresAt` + timestamps.
- (optional) `twoFactor`, `passkey` if enabled.
> This is the schema Better Auth requires — `drizzleAdapter` points at these tables.

**`apiKeys`** — for Public REST `/api/v1`:
`id`, `name`, `key` (unique, encrypted), `keyHash` (unique), `enabled` (bool), `scopes` (jsonb string[]), `expiresAt`, `lastUsedAt`, `userId` (FK) + timestamps.

### 3.2 Agent

**`agents`** — central object (reusable agent config):
`id` (text PK), `slug`, `title`, `name`, `description`, `tags` (jsonb string[]), `avatar`, `backgroundColor`, `metadata` (jsonb), `profile` (jsonb `AgentProfile`), `plugins` (jsonb `AgentPluginEntry[]`), `agencyConfig` (jsonb), `chatConfig` (jsonb, `AgentChatConfigSchema`), `fewShots` (jsonb), `model` (text), `provider` (text), `params` (jsonb), `systemRole` (text), `tts` (jsonb), `virtual` (bool), `pinned` (bool), `openingMessage` (text), `openingQuestions` (text[]), `sessionGroupId` (FK), `visibility` (`private|public`) + timestamps/soft-delete/`userId`.
> Removed: `marketIdentifier`, `societyId` (marketplace/org). `model/provider/systemRole/params/chatConfig` are the fields needed for a chat turn.
> The API's agent domain maps onto this table: `userId` = author, `systemRole` = instructions, `params` = modelParameters, `plugins` = tools, `metadata` holds accessLevel/recursionLimit (see `packages/db/src/models/agent.ts`).
> `visibility`: user-created agents are `private` by default; admin-console agents are `public` (deployment-shared, visible to every user in `agent.list` and selectable in the chat composer). The first shared agent is seeded as **Personal Agent** when none exists. `agent.list` returns the caller's own agents plus public agents; shared agents are read-only to non-admin users (`updateAgentById`/`deleteAgentById` stay author-scoped).
> Tool grants in `plugins`: plain names for builtin tools (e.g. `calculator`, `read_file`), `connector:<connectorIdOrIdentifier>` to include all enabled tools of the user's matching connected connector (`connectorTools.permission != 'disabled'`), or `connector:<connectorIdOrIdentifier>:<toolName>` to grant a single connector tool. Server verifies connector ownership and matches by connector row id or identifier at turn build time, so shared agents configured with `connector:google-workspace:calendar_create_event` work with each user's own Google Workspace connection.

**`agentsKnowledgeBases`** — n-n agent ↔ knowledge base: `agentId`+`knowledgeBaseId` (PK), `enabled` (bool) + userId/timestamps.

**`agentsFiles`** — n-n agent ↔ file: `fileId`+`agentId` (PK), `enabled` + userId/timestamps.

### 3.3 Chat (conversation)

**`conversations`** (modeled after LobeHub's `topics`):
`id`, `title`, `favorite` (bool), `agentId` (FK agents, ← this is the "agent-native topic"), `userId` (FK, notNull), `description`, `historySummary` (text), `metadata` (jsonb), `trigger` (`cron|chat|api|eval|share`), `mode` (`temp|test|default`), `status` (enum `active|running|waitingForHuman|scheduled|failed|completed|archived|unread`), `completedAt`, `model`, `provider`, **usage aggregates** (`totalCost` numeric, `totalInputTokens`/`totalOutputTokens`/`totalTokens` bigint, `cost`/`usage` jsonb) + `timestamps`/soft-delete.
> Keep: `agentId` links the agent to the conversation; aggregates for stats/budget. Removed: `sessionId` (legacy), `groupId`, `projectId`, `projectWorkingDirectoryId`, `senderId`, `editorData`.
> `favorite`, `status`, `totalTokens` are parts Mera should have.
> `historySummary` holds the latest `/compact` handoff summary; the matching assistant message stores it in `messages.content` with `metadata.compact: { inputTokens, outputTokens }`.

**`conversationDocuments`** (per `topicDocuments`) — n-n conversation ↔ document: `conversationId`+`documentId` (PK), `userId`.

**`messages`**:
`id`, `role` (varchar, notNull), `content` (text), `reasoning` (jsonb), `search` (jsonb), `metadata` (jsonb), `usage` (jsonb `ModelUsage`), `model`, `provider`, `favorite` (bool), `error` (jsonb), `tools` (jsonb), `traceId`, `userId` (notNull), `conversationId` (FK, notNull), `parentId` (FK self, nullable), `agentId` (FK), `targetId` (text) + `clientId`, timestamps, soft-delete.
> Keep `usage` as its own column (not inside metadata) + expression indexes `(usage->>'cost')`, `(usage->>'totalTokens')`. Removed `sessionId`, `groupId`, `threadId` (deferred), `quotaId`, `messageGroupId`.
> Chat assistant messages keep turn details in `metadata`: `sources`, and when present `thinking`, `thinkingDuration`, and `activities` (normalized `AssistantActivity[]` timeline for replay; `chat.history` hydrates them onto the message). A `/compact` summary message carries `metadata.compact: { inputTokens, outputTokens }`; the UI renders the summary plus the `Session compacted · … in · … out` divider, and later turns start history at the latest compact message.

**`messagePlugins`** (tool call in a message): `id` (FK messages, PK), `toolCallId`, `type`, `apiName`, `arguments`, `identifier`, `intervention` (jsonb), `state` (jsonb), `error` (jsonb), `userId`.

**`messagesFiles`** — n-n message ↔ file: `fileId`+`messageId` (PK), `userId`.

**`messageTranslates`** — translations: `id` (FK messages, PK), `content`, `from`, `to`, `userId`.

> Deferred/not needed in v1: `messageGroups` (parallel multi-model), `messageTTS`, `messageQueries`/`messageQueryChunks`/`messageChunks` (add when RAG records relationships).

### 3.4 File & Knowledge (RAG)

**`globalFiles`** — content-based dedupe (sha256): `hashId` (varchar PK), `fileType`, `size`, `url`, `metadata` (jsonb), `creator` (FK users).

**`files`** — user files:
`id` (text PK), `userId` (FK, notNull), `fileType` (mime), `fileHash` (FK `globalFiles.hashId`), `name`, `size`, `url`, `source`, `parentId` (FK documents), `metadata` (jsonb), `chunkTaskId`/`embeddingTaskId` (FK `asyncTasks`) + timestamps/soft-delete.

**`knowledgeBases`**:
`id`, `name` (notNull), `description`, `avatar`, `type` (text, `agent|project|null` for dedicated KBs), `isPublic` (bool), `settings` (jsonb) + `userId`/timestamps/soft-delete.

**`knowledgeBaseFiles`** — n-n: `knowledgeBaseId`+`fileId` (PK), `userId`.

**`documents`** — parsed content (file or web/agent):
`id` (varchar PK), `title`, `description`, `content` (text), `fileType` (notNull; mime for files, `custom/folder` for folders), `filename`, `totalCharCount`/`totalLineCount` (int, notNull), `metadata` (jsonb), `pages` (jsonb `LobeDocumentPage[]`), `sourceType` (enum `file|web|api|topic|agent`), `source` (notNull; object storage key for files), `fileId` (FK), `knowledgeBaseId` (FK), `parentId` (FK self, folder tree), `editorData` (jsonb), `slug`, `userId` (notNull) + timestamps/soft-delete.

> Pipeline status lives in `documents.metadata`: `embeddingStatus` (`pending|processing|completed|failed`), `embeddingError`, `chunkCount`, `fileSize`, `mimeType`. The frontend polls via `GET /documents/:id`.

**`chunks`**: `id` (uuid PK), `text`, `abstract`, `metadata` (jsonb), `index` (int), `type` (varchar), `userId` + timestamps.

**`embeddings`**: `id` (uuid PK), `chunkId` (FK, unique), `embeddings` (**`vector('embeddings', { dimensions })`** — pgvector), `model` (text), `userId`.

**`documentChunks`** — n-n document ↔ chunk: `documentId`+`chunkId` (PK), `pageIndex` (int), `userId`.

> `unstructuredChunks` (raw chunks per file) — add when the parser needs it; can drop for v1.

### 3.5 Infrastructure

**`asyncTasks`** - background jobs (parse/chunk/embed): `id` (uuid PK), `type`, `status`, `error` (jsonb), `inferenceId`, `duration` (int), `parentId` (uuid), `metadata` (jsonb) + `userId`/timestamps.

**`systemSettings`** - deployment-wide runtime config overrides managed from the admin console (migration `0006_admin_system_settings`):
`key` (text PK; registry key, e.g. `LLM_MODEL`, `GOOGLE_OAUTH_CLIENT_SECRET`, `R2_ENABLED`), `value` (text; JSON-encoded for non-secrets, AES-256-GCM ciphertext via `encryptSecret` for secrets), `secret` (bool), `updatedBy` (userId, nullable), timestamps.
> Registry + validation live in `apps/server/src/services/admin/settings.ts`; env remains the baseline/default. Missing row = use env default. Secrets are write-only over the API (never returned; responses expose only `hasValue` + `maskedValue`). Keys marked `restartRequired` take effect after a server restart; malformed stored values are ignored with a warning and fall back to env.

### 3.6 Memory (User Memory — learning from LobeHub)

Extracted from conversations, stored structurally + as vectors, recalled into context. **Vector dimension: 1024**
(matching `EMBEDDING_DIM` + the existing `embeddings` column), **HNSW `vector_cosine_ops`** index.
Removed compared to LobeHub: `workspaceId`/`projectId` (Mera doesn't have those tables yet) and the `experiences`
table (deprecated). `agentId` is kept for per-agent memory.

**M1 — core.**

**`userMemories`** (base; every subclass table has a `userMemoryId` FK back to here):
`id` (text PK), `userId` (FK, notNull), `memoryCategory`, `memoryLayer`, `memoryType`,
`metadata` (jsonb), `tags` (text[]), `title`, `summary` (text) + `summaryVector` (**vector(1024)**),
`details` (text) + `detailsVector` (**vector(1024)**), `status`, `state` (text — lifecycle),
`userLocked` (bool — if the user edits it, consolidation won't overwrite it), `accessedCount` (int),
`lastAccessedAt`, `capturedAt` + `timestamps`/soft-delete. HNSW indexes for both vectors.

**`userMemoryOperations`** — audit + approval/undo queue: `id` (text PK), `userId` (FK),
`metadata` (jsonb), `op` (text), `actor` (text `pipeline|user|agent`), `targets` (jsonb),
`before` (jsonb), `after` (jsonb), `confidence` (real), `reason` (text), `gate` (text),
`state` (text, `pending` = awaiting approval), `resolvedAt` + `timestamps`.

**M2 — structured layers** (each table has a `userMemoryId` FK).

- **`userMemoryIdentities`**: `type`, `description` + `descriptionVector` (1024), `episodicDate`, `relationship`, `role`, `entityId` (FK), `capturedAt`.
- **`userMemoryPreferences`**: `conclusionDirectives` + `conclusionDirectivesVector` (1024), `type`, `suggestions`, `scorePriority` (numeric), `holderEntityId`/`appliesToEntityId` (FK), `scope`, `evidenceSource`, `evidenceCount`, `lastEvidenceAt`, `capturedAt`.
- **`userMemoryActivities`**: `type`, `status`, `timezone`, `startsAt`/`endsAt`, `associatedObjects`/`Subjects`/`Locations` (jsonb), `notes`, `narrative` + `narrativeVector` (1024), `feedback` + `feedbackVector` (1024), `dossierId` (FK), `injectable` (bool), `capturedAt`.
- **`userMemoryContexts`**: `title`, `description` + `descriptionVector` (1024), `type`, `currentStatus`, `scoreImpact`/`scoreUrgency` (numeric), `now`, `nextSteps`/`openQuestions` (jsonb), `firstSeenAt`, `lastEvidenceAt`, `synthesizedAt`, `capturedAt`.
- **`userMemoryDossiers`**: `contextId` (FK), `agentId` (FK), `title`, `summary` + `summaryVector` (1024), `now`, `decisions` (jsonb), `status`, `firstSeenAt`, `lastEvidenceAt`, `activityCount`, `visibility`, `capturedAt`.
- **`userMemoryEntities`**: `parentEntityId` (FK self), `agentId` (FK), `name`, `type`, `relationship`, `role`, `description` + `descriptionVector` (1024), `isSelf` (bool, unique per user), `visibility`.
- **`userMemoryEntityNames`**: `entityId` (FK), `name`, `normalized`, `kind`, `sourceMemoryId` (FK) — unique(`entityId`,`normalized`).
- **`userMemoryEdges`**: `sourceMemoryId`/`targetMemoryId` (FK to `userMemories`), `relation`, `evidenceCount` — unique(`source`,`target`,`relation`).

**M3 — persona.**

- **`userMemoryPersonaDocuments`**: `profile` (default `default`), `tagline`, `persona`, `memoryIds`/`sourceIds` (jsonb), `version` (int), `capturedAt` — unique(`userId`,`profile`).
- **`userMemoryPersonaDocumentHistories`**: `personaId` (FK), `profile`, `snapshotPersona`/`snapshotTagline`, `reasoning`, `diffPersona`/`diffTagline`, `snapshot`, `summary`, `editedBy`, `memoryIds`/`sourceIds`, `previousVersion`/`nextVersion`, `capturedAt`.

> **Settings**: per user in **`user_settings.memory`** (jsonb column **already exists, not used yet**); per agent
> in **`agents.chatConfig`** (column already exists) — needs to be surfaced through `models/agent.ts` + `types/agent.ts` +
> tRPC agent. Record pipeline operations via the internal async router (`/webapi/async/*`, `async_tasks`,
> internal JWT) like knowledge.

### 3.7 Connectors, OAuth & MCP

All tables follow D1 (camelCase quoted), with `timestamps` and `userId` FK cascade unless noted. Secrets are stored only as AES-256-GCM (`encryptSecret`, `iv.tag.ciphertext`) and never returned to the client.

**`oauthClients`** — per-user OAuth app override (Google/Atlassian):
`id` (uuid PK), `userId` (FK cascade), `provider` (`google | atlassian`), `clientId`, `clientSecretEncrypted`, `metadata` (jsonb), timestamps; unique `(userId, provider)`.
> Deployment admin client comes from env (`GOOGLE_OAUTH_CLIENT_ID/SECRET`, `JIRA_OAUTH_CLIENT_ID/SECRET`). Resolution when starting authorization: **user's own row if present → admin env client → not-configured error**. Client secret is write-only over the API (responses expose `hasSecret` + masked hint only). Tokens are bound to the client ID that issued them: removing/switching a client (user → admin or vice versa) requires reconnecting; connection errors never silently switch clients.

**`connectors`** — one installed external connection per (user, identifier):
`id` (uuid PK), `userId` (FK cascade), `catalogId` (nullable; curated/registry id), `identifier` (wire source id, e.g. `google-workspace`, `jira`, `smithery:<name>`), `name`, `kind` (`native | mcp_http | mcp_stdio`), `source` (`catalog | custom`), `config` (jsonb: non-secret endpoint/command/args/cloudId/etc.), `authType` (`none | oauth2 | api_key | headers`), `authConfig` (jsonb: endpoint/issuer/scopes/oauth registration scheme — no secrets), `credentialsEncrypted` (text: access/refresh token, headers, API keys), `tokenExpiresAt` (timestamptz, indexed), `refreshState` (jsonb: `{ status: 'pending'|'idle', owner, deadline }` lock for refresh), `status` (`pending_auth | connected | error | disconnected`), `enabled` (bool), `lastError`, `lastSyncedAt`, timestamps; unique `(userId, identifier)`.
> Multi-account per connector (multiple Google accounts) is deferred; add a `connectorLinks` table later without changing this shape. Credentials for MCP OAuth (client id/secret, registration access token) live in `authConfig`/`credentialsEncrypted` as applicable; `oauth` client resolution follows pre-registered → CIMD → DCR.

**`connectorTools`** — synced tool manifest for a connector:
`id` (uuid PK), `connectorId` (FK cascade), `toolName` (raw name on adapter/MCP server), `displayName`, `description`, `inputSchema` (jsonb), `outputSchema` (jsonb, nullable), `category` (`read | write | delete | other`), `permission` (`auto | needs_approval | disabled`), `metadata` (jsonb), `syncedAt`, timestamps; unique `(connectorId, toolName)`.
> Sync upserts manifest fields only and **never overwrites `permission`**; new tools get the manifest default (read → `auto`, write/delete → `needs_approval`). Tools removed from the source are deleted or tombstoned if referenced. Wire name exposed to the model is `${sourceId}____${toolName}` (hashed segment when invalid/long), derived in `@mera/tools`.

**`oauthStates`** — one-time OAuth state (native + MCP):
`state` (text PK), `userId` (FK cascade), `connectorId` (FK cascade, nullable for install-before-create), `flow` (`native | mcp`), `codeVerifier` (nullable, PKCE), `returnTo` (nullable), `expiresAt` (TTL 10 min), `consumedAt` (nullable, one-time); timestamps.
> Callback route: `GET /webapi/connectors/oauth/callback` (redirect URI `${APP_URL}/webapi/connectors/oauth/callback`). Verify state belongs to the caller, unexpired, unconsumed before exchanging the code.

**`agentRuns`** — paused/resumable agent turns (approval/human-in-the-loop):
`id` (uuid PK), `userId` (FK cascade), `conversationId` (FK cascade), `agentId` (nullable), `status` (`waiting_for_human | completed | failed | expired`), `state` (jsonb: serialized `AgentState` + pending tool batch), `pendingRequest` (jsonb: approval/prompt/select request), `expiresAt`, timestamps.
> Used by the SSE `approval_required` flow; approve/reject resumes through `services/chat` and then marks the run completed. Expired runs are cleaned up by a background job.

**`marketplaceServers`** — cached catalog from the Official MCP Registry:
`name` (text PK, registry server name), `version`, `title`, `description`, `iconUrl`, `homepage`, `repoUrl`, `remotes` (jsonb: array of `{ type, url, headers? }`), `packages` (jsonb: array of `{ registryType, identifier, version, runtimeHint, transport, runtimeArguments, environmentVariables }`), `categories` (text[], optional), `status` (`active | deprecated | removed`), `registryUpdatedAt`, `syncedAt`, timestamps (indexed on `status`, `syncedAt`).
> Synced by `services/marketplace` (cursor pagination, `version=latest`, `updated_since` incremental) behind a `MarketplaceSource` interface; local search over name/title/description; curated static entries live in `@mera/connectors` and are merged ahead of registry rows.

### 3.8 Reasoning metadata (no new table)

`ModelInfo` gains an explicit `supportsReasoning?: boolean` (alongside provider-published `reasoning?: ModelReasoning`), plus optional `kind` and `deprecated` metadata from models.dev. Sources: live provider metadata (`ollama /api/show` capabilities includes `thinking`; OpenRouter reasoning gated by `supported_parameters`), models.dev catalog shard (`capabilities.reasoning` effort/toggle shape, `type`, `status`), static `ModelCard.abilities` containing `'reasoning'`. Available models only carry `reasoning` control when supported; deprecated models are filtered from the catalog; backend ignores reasoning effort fields for unsupported models. No schema change.

## 4. LobeHub → Mera mapping (summary)

| LobeHub | Mera | Notes |
|---|---|---|
| `users` + `userSettings` | `users` + `userSettings` | merge Better Auth fields into `users` |
| `session`/`account`/`verification`/`twoFactor`/`passkey` | `authSessions`/`accounts`/`verifications` (+optional) | renamed to avoid domain clashes |
| `apiKey` | `apiKeys` | for `/api/v1` |
| `agent` + `agentsKnowledgeBases` + `agentsFiles` | as above | drop market/society/skills |
| `topic` (+`topicDocuments`) | `conversations` (+`conversationDocuments`) | `topics`→`conversations`; legacy `sessions` dropped |
| `message` (+`messagePlugins`,`messagesFiles`,`messageTranslates`) | as above | drop `messageGroups`/`threads` in v1 |
| `file`/`globalFiles`/`knowledgeBases`/`knowledgeBaseFiles`/`documents` | as above | keep |
| `rag` (`chunks`/`embeddings`/`documentChunks`) | as above | pgvector; chunking in `@mera/rag` |
| `asyncTask` | `asyncTasks` | keep |
| `userMemories*` + `user_memories_operations` | `userMemories*` + `userMemoryOperations` | §3.6; drop workspace/project + `experiences`; keep `agentId`; 1024-dim vectors + HNSW cosine |
| `user_connectors` + `user_connector_tools` | `connectors` + `connectorTools` | §3.7; add `oauthClients` (user override) + `oauthStates`; MCP client only |
| connector OAuth state store | `oauthStates` | one-time state + PKCE verifier, TTL 10 min |
| — (Mera addition) | `agentRuns` | paused `AgentState` for approval resume |
| — (Mera addition) | `marketplaceServers` | cached Official MCP Registry catalog |
| — (Mera addition) | `systemSettings` | admin-console runtime config overrides (secrets encrypted) |

**Not carried into v1**: `workspace`, `chatGroup`, `thread` (deferred), `project`, `goal*`, `task*`, `channel`, `messenger*`, `notification`, `rbac`, `resourcePermission`, `topicShare`/`fileShare`/`agentShare`, inbound MCP server, multi-account connector links.
> Connectors + marketplace are now in §3.7 (previously deferred). `userMemories` was previously deferred — now included in §3.6 (work through stages M1→M3).

## 5. Zod strategy

- **DB zod**: `drizzle-zod` in `@mera/db` (`insertXSchema`, `updateXSchema`), overridden when jsonb/enum needs it.
- **Wire zod**: `@mera/types` — shapes crossing boundaries (tRPC input, REST body, env, LLM response). One shape per concept.
- **Enums**: a `const` array shared by the column + zod (don't repeat values).
- **Don't** hand-write zod duplicating DB columns; only write zod for things not inferable from columns (structured jsonb payloads, wire DTOs).

Example (illustrative, camelCase per D1):

```ts
// packages/db/src/schemas/conversation.ts
import { boolean, pgTable, text, uuid } from 'drizzle-orm/pg-core';
import { createInsertSchema } from 'drizzle-zod';
import { z } from 'zod';

export const CONVERSATION_STATUS = ['active', 'running', 'failed', 'completed', 'archived'] as const;

export const conversations = pgTable('conversations', {
  id: uuid('id').primaryKey().defaultRandom(),
  userId: uuid('userId').notNull().references(() => users.id, { onDelete: 'cascade' }),
  agentId: uuid('agentId').references(() => agents.id, { onDelete: 'cascade' }),
  title: text('title'),
  status: text('status', { enum: CONVERSATION_STATUS }),
  favorite: boolean('favorite').default(false),
});

export const insertConversationSchema = createInsertSchema(conversations, {
  status: z.enum(CONVERSATION_STATUS).nullish(),
});
export type ConversationItem = typeof conversations.$inferSelect;
```

## 6. Points for you to decide

1. **D1 — column naming**: ✅ **keep `camelCase`** (decided).
2. **D2 — `conversations` or switch to `topics`**: ✅ **keep `conversations`** (decided).
3. **D3 — drop `workspace`** for v1: ✅ **drop** (decided).
4. Scope of tables in §3 — keep as is, or add/remove any (e.g. keep `threads` to have branching now)?
5. **Schema file naming**: ✅ approved — `packages/db/src/schemas/<entity>.ts` (one entity per file, camelCase, per LobeHub).
6. **Connector OAuth ownership**: ✅ admin env client default, per-user `oauthClients` override with full fallback (user → admin → error); Google/Atlassian pre-registered only; MCP OAuth resolution pre-registration → CIMD → DCR.
7. **MCP scope**: ✅ client only; stdio gated (`MCP_STDIO_ENABLED=false` default); marketplace from Official MCP Registry (free, keyless) cached in `marketplaceServers`.
8. **Builtin tools**: ✅ add filesystem sandbox tools + discovery tools (§3.8 architecture tooling layer); filesystem writes need approval.
