# Đề xuất data model (schema) — học từ LobeHub

> Trạng thái: **đã chốt D1 camelCase, D2 `conversations`, D3 bỏ workspace, tên file schema `schemas/<entity>.ts`.** Nguồn: schema thật của LobeHub
> (`lobehub/lobehub`, `canary`, `packages/database/src/schemas/`), lược bỏ những phần Mera chưa cần.

## 1. Cách LobeHub làm schema (đáng học)

1. **Drizzle `pgTable` là nguồn sự thật cho DB.** Mỗi file `schemas/<entity>.ts` khai báo bảng + index + FK.
2. **Zod sinh từ Drizzle bằng `drizzle-zod`**:
   - `createInsertSchema(table)` → schema cho insert.
   - `createUpdateSchema(table)` → schema cho update (partial an toàn với Zod 4).
   - Không viết tay zod trùng với cột.
3. **Enum khai báo một lần dưới dạng `const` array**, dùng cho **cả** cột (`text('type', { enum })`) **lẫn** zod (`z.enum(...)`) để không lệch:
   ```ts
   export const SESSION_TYPE = ['agent', 'group'] as const;
   type: text('type', { enum: SESSION_TYPE }).default('agent'),
   ```
4. **Override zod khi cần** (jsonb có schema riêng, enum bị "ô nhiễm" suy luận của Zod 4):
   ```ts
   export const insertAgentSchema = createInsertSchema(agents, {
     chatConfig: AgentChatConfigSchema.nullish(),
     visibility: z.enum(AGENT_VISIBILITY).optional(),
   });
   ```
5. **Wire/domain zod tách khỏi DB zod** — DB zod ở `@mera/db`, contract qua biên giới ở `@mera/types`.
6. **Helper dùng chung** (`_helpers.ts`): `timestamps` (accessedAt/createdAt/updatedAt), `softDeleteColumns` (deletedAt/isDeleted), `amountNumeric` (numeric 20,6 → number).
7. **Quy ước mọi bảng**: có `userId` (FK cascade), `clientId` (đồng bộ offline, unique cùng userId), timestamps; bảng nội dung người dùng có soft-delete.
8. **Tên file ngắn, một thực thể một file**; `index.ts` re-export.

## 2. Quy ước cần chốt trước (chặn triển khai)

| # | Vấn đề | LobeHub | Mera hiện tại (`backend/src/modules/*/model.ts`) | Đề xuất |
|---|---|---|---|---|
| D1 | **Tên cột DB** | `snake_case` (`user_id`, `agent_id`) | **camelCase quoted** (`"userId"`, `"agentId"`) — đúng `CLAUDE.md` | Giữ **camelCase** (khớp rule + code sẵn có). Học *shape* của LobeHub, không bắt chước naming. |
| D2 | **Đơn vị hội thoại** | `topics` (agent-native); `sessions` **deprecated** | `conversations` (+ `messages`) | Giữ tên Mera **`conversations`**, mô hình theo `topics` của LobeHub (có `agentId`). |
| D3 | **Workspace/org** | Có (`workspace_id` khắp nơi) | Không | **Bỏ** cho v1 (single-tenant theo user) — đã chốt; thêm sau nếu cần. |
| D4 | **Better Auth session** | Đặt `auth_sessions` để không đụng domain `sessions` | Chưa có | Đặt tên bảng auth rõ ràng (`authSession`/`account`/`verification`). |
| D5 | **Thread (branching)** | Có `threads` | Không | **Hoãn** (v1 chưa cần; cột `parentId` trên message đã đủ cho giờ). |

## 3. Schema đề xuất (các bảng lõi)

Ký hiệu type theo Drizzle. Cột chung `id/createdAt/updatedAt/accessedAt/deletedAt/isDeleted/userId/clientId` ghi một lần ở đầu, không lặp lại.

### 3.1 User & auth

**`users`** — gộp profile + field Better Auth:
`id` (text PK), `email` (unique), `normalizedEmail` (unique), `emailVerified` (bool, cho Better Auth), `username` (unique), `avatar`, `phone` (unique), `firstName`, `lastName`, `fullName`, `interests` (varchar[64][]), `preference` (jsonb, default `DEFAULT_PREFERENCE`), `onboarding` (jsonb), `lastActiveAt` (timestamptz), `role` (Better Auth admin), `banned` (bool), `banReason`, `banExpires`, `twoFactorEnabled` (bool) + `timestamps`.
> Bỏ so với LobeHub: `clerkCreatedAt`, `isOnboarded` (deprecated), `agentOnboarding`, `phoneNumberVerified` (giữ nếu 2FA/SĐT).

**`userSettings`** — 1-1 với user (`id` = FK users):
`tts`, `hotkey`, `keyVaults` (text), `general`, `languageModel`, `systemAgent`, `defaultAgent`, `memory`, `tool`, `image`, `notification` — đều jsonb.

**`aiProviders`** — BYOK: một credential cho mỗi cặp (user, provider):
`id`, `userId` (FK cascade), `provider`, `apiKeyEncrypted` (AES-256-GCM, dạng `iv.tag.ciphertext`), `keyHint` (4 ký tự cuối để hiển thị lại), `baseUrl` (nullable) + `timestamps`; unique `(userId, provider)`.
> Plain key không bao giờ ghi DB. Secret mã hoá lấy từ `BYOK_SECRET`, fallback `AUTH_SECRET` rồi `JWKS_KEY`.

**Better Auth** (theo `betterAuth.ts`, đổi tên bảng cho rõ):
- `authSessions`: `id`, `token` (unique), `userId` (FK), `expiresAt`, `ipAddress`, `userAgent`, `impersonatedBy` + createdAt/updatedAt.
- `accounts`: `id`, `userId` (FK), `accountId`, `providerId`, `password`, `accessToken`, `refreshToken` (+expires), `idToken`, `scope` + timestamps.
- `verifications`: `id`, `identifier`, `value`, `expiresAt` + timestamps.
- (tùy chọn) `twoFactor`, `passkey` nếu bật.
> Đây là schema Better Auth yêu cầu — `drizzleAdapter` trỏ vào các bảng này.

**`apiKeys`** — cho Public REST `/api/v1`:
`id`, `name`, `key` (unique, mã hoá), `keyHash` (unique), `enabled` (bool), `scopes` (jsonb string[]), `expiresAt`, `lastUsedAt`, `userId` (FK) + timestamps.

### 3.2 Agent

**`agents`** — object trung tâm (config agent tái dùng):
`id` (text PK), `slug`, `title`, `name`, `description`, `tags` (jsonb string[]), `avatar`, `backgroundColor`, `metadata` (jsonb), `profile` (jsonb `AgentProfile`), `plugins` (jsonb `AgentPluginEntry[]`), `agencyConfig` (jsonb), `chatConfig` (jsonb, `AgentChatConfigSchema`), `fewShots` (jsonb), `model` (text), `provider` (text), `params` (jsonb), `systemRole` (text), `tts` (jsonb), `virtual` (bool), `pinned` (bool), `openingMessage` (text), `openingQuestions` (text[]), `sessionGroupId` (FK), `visibility` (`private|public`) + timestamps/soft-delete/`userId`.
> Bỏ: `marketIdentifier`, `societyId` (marketplace/org). `model/provider/systemRole/params/chatConfig` là các field cần cho chat turn.
> Domain agent của API map lên bảng này: `userId` = author, `systemRole` = instructions, `params` = modelParameters, `plugins` = tools, `metadata` giữ accessLevel/recursionLimit (xem `packages/db/src/models/agent.ts`).

**`agentsKnowledgeBases`** — n-n agent ↔ knowledge base: `agentId`+`knowledgeBaseId` (PK), `enabled` (bool) + userId/timestamps.

**`agentsFiles`** — n-n agent ↔ file: `fileId`+`agentId` (PK), `enabled` + userId/timestamps.

### 3.3 Chat (hội thoại)

**`conversations`** (mô hình theo `topics` của LobeHub):
`id`, `title`, `favorite` (bool), `agentId` (FK agents, ← đây là "agent-native topic"), `userId` (FK, notNull), `description`, `historySummary` (text), `metadata` (jsonb), `trigger` (`cron|chat|api|eval|share`), `mode` (`temp|test|default`), `status` (enum `active|running|waitingForHuman|scheduled|failed|completed|archived|unread`), `completedAt`, `model`, `provider`, **usage aggregates** (`totalCost` numeric, `totalInputTokens`/`totalOutputTokens`/`totalTokens` bigint, `cost`/`usage` jsonb) + `timestamps`/soft-delete.
> Giữ: `agentId` gắn agent vào hội thoại; aggregates để thống kê/ngân sách. Bỏ: `sessionId` (legacy), `groupId`, `projectId`, `projectWorkingDirectoryId`, `senderId`, `editorData`.
> `favorite`, `status`, `totalTokens` là phần Mera nên có.

**`conversationDocuments`** (theo `topicDocuments`) — n-n hội thoại ↔ tài liệu: `conversationId`+`documentId` (PK), `userId`.

**`messages`**:
`id`, `role` (varchar, notNull), `content` (text), `reasoning` (jsonb), `search` (jsonb), `metadata` (jsonb), `usage` (jsonb `ModelUsage`), `model`, `provider`, `favorite` (bool), `error` (jsonb), `tools` (jsonb), `traceId`, `userId` (notNull), `conversationId` (FK, notNull), `parentId` (FK self, nullable), `agentId` (FK), `targetId` (text) + `clientId`, timestamps, soft-delete.
> Giữ `usage` tách cột (không để trong metadata) + index biểu thức `(usage->>'cost')`, `(usage->>'totalTokens')`. Bỏ `sessionId`, `groupId`, `threadId` (hoãn), `quotaId`, `messageGroupId`.

**`messagePlugins`** (tool call trong message): `id` (FK messages, PK), `toolCallId`, `type`, `apiName`, `arguments`, `identifier`, `intervention` (jsonb), `state` (jsonb), `error` (jsonb), `userId`.

**`messagesFiles`** — n-n message ↔ file: `fileId`+`messageId` (PK), `userId`.

**`messageTranslates`** — bản dịch: `id` (FK messages, PK), `content`, `from`, `to`, `userId`.

> Hoãn/không cần v1: `messageGroups` (multi-model song song), `messageTTS`, `messageQueries`/`messageQueryChunks`/`messageChunks` (thêm khi RAG ghi quan hệ).

### 3.4 File & Knowledge (RAG)

**`globalFiles`** — dedupe theo nội dung (sha256): `hashId` (varchar PK), `fileType`, `size`, `url`, `metadata` (jsonb), `creator` (FK users).

**`files`** — file của user:
`id` (text PK), `userId` (FK, notNull), `fileType` (mime), `fileHash` (FK `globalFiles.hashId`), `name`, `size`, `url`, `source`, `parentId` (FK documents), `metadata` (jsonb), `chunkTaskId`/`embeddingTaskId` (FK `asyncTasks`) + timestamps/soft-delete.

**`knowledgeBases`**:
`id`, `name` (notNull), `description`, `avatar`, `type` (text, `agent|project|null` cho KB dành riêng), `isPublic` (bool), `settings` (jsonb) + `userId`/timestamps/soft-delete.

**`knowledgeBaseFiles`** — n-n: `knowledgeBaseId`+`fileId` (PK), `userId`.

**`documents`** — nội dung đã parse (file hoặc web/agent):
`id` (varchar PK), `title`, `description`, `content` (text), `fileType` (notNull; mime cho file, `custom/folder` cho folder), `filename`, `totalCharCount`/`totalLineCount` (int, notNull), `metadata` (jsonb), `pages` (jsonb `LobeDocumentPage[]`), `sourceType` (enum `file|web|api|topic|agent`), `source` (notNull; key object storage cho file), `fileId` (FK), `knowledgeBaseId` (FK), `parentId` (FK self, cây folder), `editorData` (jsonb), `slug`, `userId` (notNull) + timestamps/soft-delete.

> Trạng thái pipeline nằm trong `documents.metadata`: `embeddingStatus` (`pending|processing|completed|failed`), `embeddingError`, `chunkCount`, `fileSize`, `mimeType`. Frontend poll qua `GET /documents/:id`.

**`chunks`**: `id` (uuid PK), `text`, `abstract`, `metadata` (jsonb), `index` (int), `type` (varchar), `userId` + timestamps.

**`embeddings`**: `id` (uuid PK), `chunkId` (FK, unique), `embeddings` (**`vector('embeddings', { dimensions })`** — pgvector), `model` (text), `userId`.

**`documentChunks`** — n-n document ↔ chunk: `documentId`+`chunkId` (PK), `pageIndex` (int), `userId`.

> `unstructuredChunks` (chunk thô theo file) — thêm khi parser cần; có thể bỏ v1.

### 3.5 Hạ tầng

**`asyncTasks`** — job nền (parse/chunk/embed): `id` (uuid PK), `type`, `status`, `error` (jsonb), `inferenceId`, `duration` (int), `parentId` (uuid), `metadata` (jsonb) + `userId`/timestamps.

### 3.6 Memory (User Memory — học từ LobeHub)

Trích xuất từ hội thoại, lưu có cấu trúc + vector, recall vào ngữ cảnh. **Chiều vector: 1024**
(khớp `EMBEDDING_DIM` + cột `embeddings` hiện có), index **HNSW `vector_cosine_ops`**.
Bỏ so với LobeHub: `workspaceId`/`projectId` (Mera chưa có bảng đó) và bảng `experiences`
(deprecated). Giữ `agentId` cho memory theo agent.

**M1 — lõi.**

**`userMemories`** (base; mọi lớp con đều có FK `userMemoryId` về đây):
`id` (text PK), `userId` (FK, notNull), `memoryCategory`, `memoryLayer`, `memoryType`,
`metadata` (jsonb), `tags` (text[]), `title`, `summary` (text) + `summaryVector` (**vector(1024)**),
`details` (text) + `detailsVector` (**vector(1024)**), `status`, `state` (text — vòng đời),
`userLocked` (bool — người dùng sửa thì consolidation không ghi đè), `accessedCount` (int),
`lastAccessedAt`, `capturedAt` + `timestamps`/soft-delete. Index HNSW cho cả 2 vector.

**`userMemoryOperations`** — audit + hàng đợi duyệt/undo: `id` (text PK), `userId` (FK),
`metadata` (jsonb), `op` (text), `actor` (text `pipeline|user|agent`), `targets` (jsonb),
`before` (jsonb), `after` (jsonb), `confidence` (real), `reason` (text), `gate` (text),
`state` (text, `pending` = chờ duyệt), `resolvedAt` + `timestamps`.

**M2 — các lớp cấu trúc** (mỗi bảng có `userMemoryId` FK).

- **`userMemoryIdentities`**: `type`, `description` + `descriptionVector` (1024), `episodicDate`, `relationship`, `role`, `entityId` (FK), `capturedAt`.
- **`userMemoryPreferences`**: `conclusionDirectives` + `conclusionDirectivesVector` (1024), `type`, `suggestions`, `scorePriority` (numeric), `holderEntityId`/`appliesToEntityId` (FK), `scope`, `evidenceSource`, `evidenceCount`, `lastEvidenceAt`, `capturedAt`.
- **`userMemoryActivities`**: `type`, `status`, `timezone`, `startsAt`/`endsAt`, `associatedObjects`/`Subjects`/`Locations` (jsonb), `notes`, `narrative` + `narrativeVector` (1024), `feedback` + `feedbackVector` (1024), `dossierId` (FK), `injectable` (bool), `capturedAt`.
- **`userMemoryContexts`**: `title`, `description` + `descriptionVector` (1024), `type`, `currentStatus`, `scoreImpact`/`scoreUrgency` (numeric), `now`, `nextSteps`/`openQuestions` (jsonb), `firstSeenAt`, `lastEvidenceAt`, `synthesizedAt`, `capturedAt`.
- **`userMemoryDossiers`**: `contextId` (FK), `agentId` (FK), `title`, `summary` + `summaryVector` (1024), `now`, `decisions` (jsonb), `status`, `firstSeenAt`, `lastEvidenceAt`, `activityCount`, `visibility`, `capturedAt`.
- **`userMemoryEntities`**: `parentEntityId` (FK self), `agentId` (FK), `name`, `type`, `relationship`, `role`, `description` + `descriptionVector` (1024), `isSelf` (bool, unique theo user), `visibility`.
- **`userMemoryEntityNames`**: `entityId` (FK), `name`, `normalized`, `kind`, `sourceMemoryId` (FK) — unique(`entityId`,`normalized`).
- **`userMemoryEdges`**: `sourceMemoryId`/`targetMemoryId` (FK về `userMemories`), `relation`, `evidenceCount` — unique(`source`,`target`,`relation`).

**M3 — persona.**

- **`userMemoryPersonaDocuments`**: `profile` (default `default`), `tagline`, `persona`, `memoryIds`/`sourceIds` (jsonb), `version` (int), `capturedAt` — unique(`userId`,`profile`).
- **`userMemoryPersonaDocumentHistories`**: `personaId` (FK), `profile`, `snapshotPersona`/`snapshotTagline`, `reasoning`, `diffPersona`/`diffTagline`, `snapshot`, `summary`, `editedBy`, `memoryIds`/`sourceIds`, `previousVersion`/`nextVersion`, `capturedAt`.

> **Settings**: theo user ở **`user_settings.memory`** (cột jsonb **đã có, chưa dùng**); theo agent
> ở **`agents.chatConfig`** (cột có sẵn) — cần surface qua `models/agent.ts` + `types/agent.ts` +
> tRPC agent. Lưu thao tác pipeline qua async router nội bộ (`/webapi/async/*`, `async_tasks`,
> internal JWT) như knowledge.

## 4. Ánh xạ LobeHub → Mera (tóm tắt)

| LobeHub | Mera | Ghi chú |
|---|---|---|
| `users` + `userSettings` | `users` + `userSettings` | gộp field Better Auth vào `users` |
| `session`/`account`/`verification`/`twoFactor`/`passkey` | `authSessions`/`accounts`/`verifications` (+tùy chọn) | đổi tên tránh đụng domain |
| `apiKey` | `apiKeys` | cho `/api/v1` |
| `agent` + `agentsKnowledgeBases` + `agentsFiles` | như trên | bỏ market/society/skills |
| `topic` (+`topicDocuments`) | `conversations` (+`conversationDocuments`) | `topics`→`conversations`; `sessions` legacy bỏ |
| `message` (+`messagePlugins`,`messagesFiles`,`messageTranslates`) | như trên | bỏ `messageGroups`/`threads` v1 |
| `file`/`globalFiles`/`knowledgeBases`/`knowledgeBaseFiles`/`documents` | như trên | giữ |
| `rag` (`chunks`/`embeddings`/`documentChunks`) | như trên | pgvector; chunking ở `@mera/rag` |
| `asyncTask` | `asyncTasks` | giữ |
| `userMemories*` + `user_memories_operations` | `userMemories*` + `userMemoryOperations` | §3.6; bỏ workspace/project + `experiences`; giữ `agentId`; vector 1024 + HNSW cosine |

**Không mang sang v1**: `workspace`, `chatGroup`, `thread` (hoãn), `project`, `goal*`, `task*`, `channel`, `connector`, `messenger*`, `notification`, `rbac`, `resourcePermission`, `topicShare`/`fileShare`/`agentShare`, marketplace.
> `userMemories` trước đây hoãn — nay đã đưa vào §3.6 (làm theo stage M1→M3).

## 5. Chiến lược zod

- **DB zod**: `drizzle-zod` trong `@mera/db` (`insertXSchema`, `updateXSchema`), override khi jsonb/enum cần.
- **Wire zod**: `@mera/types` — shape qua biên giới (tRPC input, REST body, env, response LLM). Một khái niệm một shape.
- **Enum**: hằng `const` array dùng chung cột + zod (không lặp giá trị).
- **Không** viết tay zod trùng cột DB; chỉ viết zod cho thứ không suy ra được từ cột (jsonb payload có cấu trúc, wire DTO).

Ví dụ mẫu (minh hoạ, camelCase theo D1):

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

## 6. Điểm cần bạn chốt

1. **D1 — tên cột**: ✅ **giữ `camelCase`** (đã chốt).
2. **D2 — `conversations` hay đổi sang `topics`**: ✅ **giữ `conversations`** (đã chốt).
3. **D3 — bỏ `workspace`** cho v1: ✅ **bỏ** (đã chốt).
4. Phạm vi bảng ở §3 — giữ thế, hay muốn thêm/bớt (vd giữ `threads` để có branching ngay)?
5. **Tên file schema**: ✅ duyệt — `packages/db/src/schemas/<entity>.ts` (một entity một file, camelCase, theo LobeHub).
