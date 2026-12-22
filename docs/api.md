# API

> `@mera/openapi` (Phase 6) mounts `/api/v1`. The OpenAPI 3.1 spec is at
> `GET /api/v1/openapi.json`, the Scalar UI at `GET /api/v1/docs` (Scalar loaded via CDN).
> This document is the list of **actual** endpoints, read from the route files — update it whenever
> a route is added/changed.

## Surfaces

A single Hono/Node host (`apps/server`) serves three surfaces, split by prefix
(`apps/server/src/host.ts`):

| Surface | Prefix | Transport | Auth |
|---|---|---|---|
| WebAPI | `/webapi/*` | Hono | Public / internal JWT for `/async` |
| Public REST | `/api/v1/*` | Hono (`@mera/openapi`) | **not mounted yet** (Phase 6); `/health` already exists |
| tRPC | `/trpc/*` | Hono (`@hono/trpc-server` + `@mera/trpc`) | Session cookie → `ctx.user` |
| Better Auth | `/api/auth/*` | Hono | Auth infrastructure |

Base URLs:

- **Dev**: web `http://localhost:5173`, admin console `http://localhost:5174`, server `http://localhost:3001`.
  Both Vite apps proxy `/api`, `/trpc` and `/webapi` → `3001`; the frontends call relative paths.
- **Prod**: nginx (port 80) proxies `/api/` → `server:3001`.

## `/api/v1` — Public REST (Hono, `@mera/openapi`)

Auth: API key via the `X-API-Key` header (except `/health`, `/openapi.json`, `/docs`).
Success envelope `{ success, data, timestamp }`; error
`{ success:false, code, message, requestId }`. Lists support `?limit` (1–200, default 50) + `?cursor`.

| Method | Path | Auth | File |
|---|---|---|---|
| GET | `/api/v1/health` | public | `@mera/openapi/src/app.ts` |
| GET | `/api/v1/me` | API key | `@mera/openapi/src/app.ts` |
| GET | `/api/v1/conversations` | API key | `@mera/openapi/src/app.ts` |
| GET | `/api/v1/conversations/:id` | API key | `@mera/openapi/src/app.ts` |
| GET | `/api/v1/conversations/:id/messages` | API key | `@mera/openapi/src/app.ts` |
| GET | `/api/v1/openapi.json` | public | `@mera/openapi/src/spec.ts` |
| GET | `/api/v1/docs` | public | `@mera/openapi/src/scalar.ts` (Scalar) |

The app is built in `createRestApp(deps)` (`@mera/openapi/src/app.ts`); the services + auth are wired in
`apps/server/src/api/rest/index.ts`. Manage API keys via tRPC (see the `apiKey.*` table).

## `/webapi` — Hono

| Method | Path | Auth | File |
|---|---|---|---|
| GET | `/webapi/health` | public | `api/webapi/index.ts` |
| GET | `/webapi/models` | session cookie | `api/webapi/models/index.ts` — all models from providers for which the user has saved a BYOK key, grouped by provider, plus `current` (the default chat model). Each model may carry `reasoning: { mode, efforts, canDisable, defaultEffort }` for provider-neutral effort sliders or on/off reasoning toggles. Deprecated models (models.dev `status`) and OpenRouter models without chat-completions endpoints are filtered out. Fetched live from `GET {baseURL}/models`, cached for 5 minutes, falls back to a static list |
| POST | `/webapi/chat/completions` | session cookie | `api/webapi/chat/index.ts` (SSE; accepts optional `provider`+`model`+`effort`+`agentId`; `effort` is `none|minimal|low|medium|high|xhigh|max`; only accepts models with `type: 'chat'` in `/webapi/models`). Sending `message: "/compact"` summarizes the conversation with the selected model instead of running an agent turn: streams the summary as `chunk` frames, emits `compacted: { inputTokens, outputTokens }`, persists the summary as an assistant message with `metadata.compact`, saves it to `conversations.historySummary`, and later turns send only the latest summary + newer messages as history |
| POST | `/webapi/knowledge/documents/upload` | session cookie | `api/webapi/knowledge/index.ts` (multipart) |
| GET | `/webapi/knowledge/documents/:documentId/file` | session cookie | `api/webapi/knowledge/index.ts` |
| GET | `/webapi/knowledge/documents/:documentId/ocr` | session cookie | `api/webapi/knowledge/index.ts` |
| POST | `/webapi/agents/:agentId/run` | session cookie | `api/webapi/agent/index.ts` |
| POST | `/webapi/agents/:agentId/stream` | session cookie | `api/webapi/agent/index.ts` (SSE) |
| POST | `/webapi/memory/chat` | session cookie | `api/webapi/memory/index.ts` (SSE) |
| POST | `/webapi/async/knowledge/chunk` | internal JWT | `api/webapi/async.ts` |
| POST | `/webapi/async/knowledge/embed` | internal JWT | `api/webapi/async.ts` |
| POST | `/webapi/async/memory/extract` | internal JWT | `api/webapi/async.ts` |

`/async` is a server-to-server router for the knowledge pipeline (the upload handler calls it
internally via `services/knowledge/trigger.ts`), protected by an internal JWT signed from
`JWKS_KEY`.

## `/trpc` — internal tRPC

Mounted in `api/trpc/index.ts` (`@hono/trpc-server`). The context resolves the Better Auth
session → `ctx.user` (`api/trpc/context.ts`); routers live in `api/trpc/<cap>/` and are merged into
`api/trpc/router.ts`. Transformer: superjson. Client: `@mera/trpc/client`
(`createClient<AppRouter>`) + React Query, transport in `apps/web/src/lib/trpc.ts`.

| Procedure | Type | Auth | File |
|---|---|---|---|
| `user.me` | query | session (`authedProcedure`) | `api/trpc/user/index.ts` |
| `user.getSettings` | query | session (`authedProcedure`) | `api/trpc/user/index.ts` |
| `user.updateSettings` | mutation | session (`authedProcedure`) | `api/trpc/user/index.ts` |
| `chat.listConversations` | query | session (`authedProcedure`) | `api/trpc/chat/index.ts` |
| `chat.getConversation` | query | session (`authedProcedure`) | `api/trpc/chat/index.ts` |
| `chat.createConversation` | mutation | session (`authedProcedure`) | `api/trpc/chat/index.ts` |
| `chat.updateConversation` | mutation | session (`authedProcedure`) | `api/trpc/chat/index.ts` |
| `chat.deleteConversation` | mutation | session (`authedProcedure`) | `api/trpc/chat/index.ts` |
| `chat.history` | query | session (`authedProcedure`) | `api/trpc/chat/index.ts` |
| `knowledge.folderCreate` | mutation | session (`authedProcedure`) | `api/trpc/knowledge/index.ts` |
| `knowledge.folderContents` | query | session (`authedProcedure`) | `api/trpc/knowledge/index.ts` |
| `knowledge.folderRename` | mutation | session (`authedProcedure`) | `api/trpc/knowledge/index.ts` |
| `knowledge.folderDelete` | mutation | session (`authedProcedure`) | `api/trpc/knowledge/index.ts` |
| `knowledge.documentList` | query | session (`authedProcedure`) | `api/trpc/knowledge/index.ts` |
| `knowledge.documentGet` | query | session (`authedProcedure`) | `api/trpc/knowledge/index.ts` |
| `knowledge.documentUpdate` | mutation | session (`authedProcedure`) | `api/trpc/knowledge/index.ts` |
| `knowledge.documentDelete` | mutation | session (`authedProcedure`) | `api/trpc/knowledge/index.ts` |
| `knowledge.search` | query | session (`authedProcedure`) | `api/trpc/knowledge/index.ts` |
| `agent.list` | query | session (`authedProcedure`); own agents + admin-shared (`public`) agents | `api/trpc/agent/index.ts` |
| `agent.get` | query | session (`authedProcedure`) | `api/trpc/agent/index.ts` |
| `agent.create` | mutation | session (`authedProcedure`) | `api/trpc/agent/index.ts` |
| `agent.update` | mutation | session (`authedProcedure`) | `api/trpc/agent/index.ts` |
| `agent.delete` | mutation | session (`authedProcedure`) | `api/trpc/agent/index.ts` |
| `memory.list` | query | session (`authedProcedure`) | `api/trpc/memory/index.ts` |
| `memory.get` | query | session (`authedProcedure`) | `api/trpc/memory/index.ts` |
| `memory.update` | mutation | session (`authedProcedure`) | `api/trpc/memory/index.ts` |
| `memory.delete` | mutation | session (`authedProcedure`) | `api/trpc/memory/index.ts` |
| `memory.settings` | query | session (`authedProcedure`) | `api/trpc/memory/index.ts` |
| `memory.updateSettings` | mutation | session (`authedProcedure`) | `api/trpc/memory/index.ts` |
| `memory.operations` | query | session (`authedProcedure`) | `api/trpc/memory/index.ts` |
| `memory.resolveOperation` | mutation | session (`authedProcedure`) | `api/trpc/memory/index.ts` |
| `apiKey.list` | query | session (`authedProcedure`) | `api/trpc/apiKey/index.ts` |
| `apiKey.create` | mutation | session (`authedProcedure`) | `api/trpc/apiKey/index.ts` |
| `apiKey.revoke` | mutation | session (`authedProcedure`) | `api/trpc/apiKey/index.ts` |
| `aiProvider.list` | query | session (`authedProcedure`) | `api/trpc/aiProvider/index.ts` |
| `aiProvider.save` | mutation | session (`authedProcedure`) | `api/trpc/aiProvider/index.ts` |
| `aiProvider.remove` | mutation | session (`authedProcedure`) | `api/trpc/aiProvider/index.ts` |
| `admin.me` | query | session (`authedProcedure`); reports `isAdmin`/`email`/`role` | `api/trpc/admin/index.ts` |
| `admin.overview` | query | admin (`adminProcedure`: `role = admin` or email in `ADMIN_EMAILS`) | `api/trpc/admin/index.ts` |
| `admin.observability` | query | admin | `api/trpc/admin/index.ts` |
| `admin.settings.list` | query | admin; registry + current values (secrets masked) | `api/trpc/admin/index.ts` |
| `admin.settings.update` | mutation | admin; `{ values: Record<string, unknown> }` → settings + `restartRequired` | `api/trpc/admin/index.ts` |
| `admin.settings.reset` | mutation | admin; `{ keys: string[] }` deletes DB overrides (env default) | `api/trpc/admin/index.ts` |
| `admin.agents.list` | query | admin; shared agents (seeds Personal Agent when none) | `api/trpc/admin/index.ts` |
| `admin.agents.tools` | query | admin; selectable builtin + connector tool groups (`connector:<identifier>:<toolName>`) | `api/trpc/admin/index.ts` |
| `admin.agents.create` | mutation | admin; `{ name, description?, instructions?, tools? }` creates a shared agent | `api/trpc/admin/index.ts` |
| `admin.agents.update` | mutation | admin; `{ agentId, ...same fields }` updates a shared agent | `api/trpc/admin/index.ts` |
| `admin.agents.delete` | mutation | admin; `{ agentId }` deletes a shared agent | `api/trpc/admin/index.ts` |

## `/api/auth/*` — Better Auth

Handled entirely by `auth.handler` (`api/auth.ts`). Endpoints are defined by Better Auth, for
example: `POST /api/auth/sign-up/email`, `POST /api/auth/sign-in/email`,
`GET /api/auth/get-session`, `POST /api/auth/sign-out`.

## Not mounted

- Chat completions / uploads via public REST, and the SDK generated from the spec (`packages/sdk`) —
  add when `/api/v1` stabilizes.

## Known gaps

- `GET /api/v1/quota/status` does not exist on the server → `404`. The quota UI is temporarily hidden;
  the `QuotaWidget` component is kept for later, and the `useChatMessaging` hook no longer calls it.
