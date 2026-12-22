# Mera — Target architecture (modular monolith)

> Status: **implemented (P1-P5)** for the tooling layer, native connectors, MCP client +
> marketplace, filesystem/discovery tools and reasoning metadata. See section 13 for the phase
> checklist and remaining optional follow-ups.
> Reference source: [lobehub/lobehub](https://github.com/lobehub/lobehub) @ branch `canary`
> (surveyed 2026-12-08). Prompt-by-prompt evidence in `REPO-RULES.md`.
> This document replaces the architecture section in the old version of `docs/conventions.md` (based on LibreChat).

## 1. Goals

- **Modular monolith**: one deployment artifact, split into modules with clear boundaries that can be extracted later.
- **Group features by capability** (one capability = one module), not by small individual features.
- **Three API surfaces**: tRPC (internal, type-safe), RESTful WebAPI (streaming/file), Public REST `/api/v1` (OpenAPI).
- **Learn Lobehub's folder layout**, use **Hono** as the unified HTTP host for all three surfaces.

## 2. Non-goals

- Do not copy the Next.js App Router part (`src/app/(backend)`), RSC — Mera does not use Next. (Better Auth **is used**, but as an external library, not by copying code.)
- Do not split packages down to the feature level (Lobehub has hundreds of packages); group by capability.
- No Python AI backend. AI runs in the TS process, **built by us following Lobehub's reference architecture** — no copying/vendoring their packages (see §16).

> **Drop Python.** All references to `services/ai` (FastAPI), `@mera/ai-client`, and the Python proxy have been removed from this document.

## 3. Principles

1. **A capability is the module unit**, expressed by **folder convention** (not a separate package per capability, exactly how Lobehub does it): `apps/server/src/api/trpc/<cap>`, `apps/server/src/services/<cap>`, its tables in `packages/db/src/schemas/`.
2. **Contract separated from implementation.** Domain models and wire types live in `packages/types`; do not use Drizzle's `$infer` as a public type.
3. **One-way dependency.** `apps/*` → `packages/*`; packages do not import `apps/*`. Cross-capability communication goes through the service facade, without touching each other's repositories/schemas.
4. **End-to-end type safety.** The SPA calls the server through the tRPC client; no hand-written DTOs for internal paths.
5. **No business logic in the HTTP layer.** Router/Hono routes only validate + authorize + call the service.

## 4. Target layout

```
mera/
├── pnpm-workspace.yaml
├── package.json                 # root scripts: build, typecheck, test, dev
├── tsconfig.json                # path aliases pointing into packages/*
├── drizzle.config.ts
│
├── apps/
│   ├── web/                     # Vite React SPA (from current src/)
│   │   └── src/
│   │       ├── modules/<m>/     # user | chat | knowledge | agent (components,hooks,api,store)
│   │       ├── components/      # shared: ui/ (shadcn) + composite
│   │       └── libs/  routes/  layouts/  stores/  styles/  utils/
│   ├── admin/                   # Vite React SPA admin console (port 5174, separate from product)
│   │   └── src/pages/           # Overview | Agents | Configuration | Observability
│   └── server/                  # Hono host (a single Hono app)
│       └── src/
│           ├── main.ts          # bootstrap (@hono/node-server)
│           ├── host.ts          # createServer(Hono) — one Hono serving every surface
│           ├── api/
│           │   ├── app.ts       # new Hono(): cors + error + mount /trpc, /webapi, /api/v1, /api/auth/*
│           │   ├── middleware/  # shared Hono middleware: requestId, cors, error, rate-limit, session
│           │   ├── trpc/<cap>/  # tRPC router + procedure handler   → /trpc
│           │   ├── webapi/<cap>/ # Hono route + handler (SSE/file)  → /webapi
│           │   └── rest/        # mount Public REST v1              → /api/v1
│           ├── services/<cap>/  # business logic + DB access (+ __tests__/)
│           ├── modules/<name>/  # DB-free engine (+ __tests__/)
│           └── utils/
│
├── packages/
│   ├── types/                   # @mera/types       — domain model + wire contracts + zod
│   ├── const/                   # @mera/const       — shared constants/enums
│   ├── utils/                   # @mera/utils       — pure helpers (date, string, id, result)
│   ├── db/                      # @mera/db          — client + schemas + models + repositories
│   ├── config/                  # @mera/config      — env (zod), logger, AppError
│   ├── auth/                    # @mera/auth        — Better Auth: config + Drizzle adapter + client
│   ├── trpc/                    # @mera/trpc        — init, context, middleware, client
│   ├── model-catalog/            # @mera/model-catalog — static data: ProviderCard + ModelCard (zero SDK)
│   ├── model-runtime/            # @mera/model-runtime — model invocation behavior (see §11): core, providers, errors
│   ├── observability/            # @mera/observability — OTel SDK + metadata-only traces/metrics/logs; Langfuse is an OTLP backend (see docs/observability.md)
│   ├── context/                 # @mera/context     — context pipeline (select/compress history, assemble prompt)
│   ├── file/                    # @mera/file        — document parsers (pdf/docx/xlsx/pptx/text)
│   ├── rag/                     # @mera/rag         — chunking + vector store + retrieval
│   ├── prompts/                 # @mera/prompts     — prompt templates
│   ├── tools/                   # @mera/tools       — tool contract, registry, wire naming, permission, ToolSource (no DB/SDK)
│   ├── tool-runtime/            # @mera/tool-runtime — single execution gateway for builtin/connector/MCP tools (no DB)
│   ├── mcp/                     # @mera/mcp         — MCP client manager (SDK; HTTP + gated stdio) + OAuth helpers
│   ├── connectors/              # @mera/connectors  — connector catalog + native adapters (Google Workspace, Jira)
│   ├── agent-runtime/           # @mera/agent-runtime — agent orchestration engine (no DB)
│   ├── builtin-tools/           # @mera/builtin-tools — calculator, current time, filesystem, tool discovery
│   └── openapi/                 # @mera/openapi     — Public REST: routes/ controllers/ middleware/ spec.ts
│
├── e2e/
└── docs/
```

Note: `packages/sdk` (SDK generated from OpenAPI) is only added once `/api/v1` is stable and there is external consumption demand.
Tests live in `__tests__/` next to code (no scattered `*.test.ts`). tRPC middleware + context in `@mera/trpc`; REST handlers in `@mera/openapi/src/controllers/`.

## 5. Layer model

Mapped from the 7-layer table in Lobehub's `docs/development/basic/feature-development.mdx` — now matching almost 1:1:

| Layer               | Mera location                     | Responsibility                                                       | Corresponding Lobehub                 |
| ------------------- | --------------------------------- | -------------------------------------------------------------------- | ------------------------------------- |
| Client service      | `apps/web/src/modules/<m>/api/`   | frontend logic, calls the tRPC client                                | `src/services/`                       |
| HTTP middleware     | `apps/server/src/api/middleware/` | shared Hono middleware (requestId, cors, error, rate-limit, session) | `src/app/(backend)/middleware/`       |
| WebAPI (Hono route) | `apps/server/src/api/webapi/`     | REST specifics: SSE, file, health, webhook                           | `src/app/(backend)/webapi/`           |
| tRPC router         | `apps/server/src/api/trpc/`       | entry, validate, authorize, call service                             | `apps/server/src/routers/`            |
| tRPC middleware     | `packages/trpc/src/middleware/`   | `userAuth`/`databaseError`/`upstreamError`                           | `packages/trpc/src/middleware/`       |
| REST handler        | `@mera/openapi/src/controllers/`  | handler for public REST (route → controller)                         | `packages/openapi/src/controllers/`   |
| Server service      | `apps/server/src/services/<cap>/` | business logic + DB access                                           | `apps/server/src/services/<domain>/`  |
| Server module       | `apps/server/src/modules/`        | DB-free module                                                       | `apps/server/src/modules/`            |
| Repository          | `packages/db/src/repositories/`   | complex queries, cross-table                                         | `packages/database/src/repositories/` |
| DB model            | `packages/db/src/models/`         | single-table CRUD                                                    | `packages/database/src/models/`       |
| Schema              | `packages/db/src/schemas/`        | Drizzle table definitions                                            | `packages/database/src/schemas/`      |

Lobehub **keeps the DB centralized** in `packages/database` and keeps routers/services in `apps/server`; Mera follows the same approach (only renaming the package to `packages/db`). The "capability" constraint is enforced by **folder naming convention** (`api/trpc/chat`, `services/chat`, `schemas` split by capability), not by splitting packages.

## 6. Capability modules

A capability = a vertical slice spanning the standard folders by name:

| Capability  | Routers               | Services              | Tables (packages/db/src/schemas)                                                                          |
| ----------- | --------------------- | --------------------- | --------------------------------------------------------------------------------------------------------- |
| `user`      | `api/trpc/user/`      | `services/user/`      | `users`*, `userSettings`                                                                                  |
| `chat`      | `api/trpc/chat/`      | `services/chat/`      | `conversations`, `messages`                                                                               |
| `knowledge` | `api/trpc/knowledge/` | `services/knowledge/` | `documents` (folder tree via `fileType='custom/folder'`), `files`/`globalFiles` (+ `chunks`/`embeddings`) |
| `agent`     | `api/trpc/agent/`     | `services/agent/`     | `agents` (+ runtime tables)                                                                               |
| `connector` | `api/trpc/connector/` | `services/connector/` | `connectors`, `connectorTools`, `oauthClients`, `oauthStates` (OAuth callback route in `api/webapi/connector/`) |
| `marketplace` | `api/trpc/marketplace/` | `services/marketplace/` | `marketplaceServers` (cached Official MCP Registry entries)                                         |
| `admin`     | `api/trpc/admin/`     | `services/admin/`     | `systemSettings` (DB overrides for runtime config, secrets encrypted)                                     |

\* `users` is owned by the `user` domain; Better Auth reads/writes the same table through the shared schema.

**Auth is NOT a capability** — it is cross-cutting infrastructure, exactly how Lobehub does it:

- `packages/auth/` — **Better Auth** provider: `defineConfig` + `drizzleAdapter` (uses the `@mera/db` schema), plugins, `auth-client` for web.
- HTTP: mount `auth.handler` at `/api/auth/*` on the Hono app.
- `packages/trpc` — `userAuth` middleware (only checks `ctx.userId`) and **context** resolving session/API key → `ctx.user`.
- `apps/server/src/api/trpc/auth/index.ts` — **thin** router for specific auth procedures (CLI pairing, scopes…).
- `services/auth/` is only created when there is dedicated logic (refresh, SSO, CLI pairing); **absent by default**.

Better Auth tables needed: `user`, `session`, `account`, `verification` (+ `apikey` if using the API key plugin).

Rules:

- A capability can contain multiple features; only split further when truly independent.
- Another capability wanting to read data → call a public function in `services/<cap>/index.ts`, do not import `repositories`/`models` directly.
- AI runtime is TS: `packages/model-runtime` (adapters + streaming + tokens) + `packages/model-catalog` (static cards) and `packages/agent-runtime` (loop engine, no DB).
- **Every chat turn runs through `@mera/agent-runtime`** (following Lobehub); tools are optional. "Chat mode / Agent mode" is just a per-conversation flag, not a separate code branch. The only exception: **preset tasks** (title generation/translation/summarization/structured output) call `@mera/model-runtime` directly. Details in §11.

## 7. Three API surfaces (host: Hono)

All three are mounted in one Hono app at `apps/server/src/api/app.ts`. Beyond the three surfaces, **Better Auth** mounts `auth.handler` at `/api/auth/*` — authentication infrastructure, not counted as an API surface. Shared HTTP middleware (requestId, cors, error, rate-limit, session) lives in `apps/server/src/api/middleware/`; tRPC middleware in `@mera/trpc`; REST middleware in `@mera/openapi/src/middleware/`.

### 7.1 Internal tRPC — `/trpc`

- Infrastructure in `@mera/trpc`: `initTRPC` called **once**, `superjson` transformer, error formatter attaching `errorData`; `baseProcedure` already has `databaseError`/`upstreamError`; `publicProcedure`/`authedProcedure` attach `userAuth`.
- Context (`apps/server/src/api/trpc/context.ts`): `{ db, user, services }` — services injected into context in Lobehub style.
- Routers are written in `apps/server/src/api/trpc/` and merged into the root router.
- Adapter: **`@hono/trpc-server`** mounted at `/trpc`.
- Client: `@mera/trpc/client` + React Query for `apps/web`.

### 7.2 RESTful WebAPI — `/webapi`

- Hono routes in `apps/server/src/api/webapi/`: SSE chat streaming (`streamSSE`), file upload/download, health, webhook.
- Only used for things that don't fit tRPC (specific transports), no logic — call the service.

### 7.3 Public REST — `/api/v1`

- Separate Hono app in `@mera/openapi` (`new Hono().basePath('/api/v1')`), mounted into `apps/server` via `createRestApp(deps)` — deps inject services + auth, keeping the package DB-free.
- OpenAPI 3.1 spec built from zod (`z.toJSONSchema`) at `src/spec.ts` → `GET /openapi.json`; Scalar UI at `/docs` (Scalar loaded via CDN, no extra dep). Not using `hono-openapi` (see §14).
- Auth via `X-API-Key` API key (service `services/apiKey`, sha256 hash). `scopes` not yet enforced. Version written in the path.
- Envelope `{ success, data, timestamp }`, errors `{ success:false, code, message, requestId }`, cursor pagination (`limit` ≤200, `cursor` = timestamp). `Idempotency-Key` not done yet.
- Stable error codes, add-only, never renamed. Currently `/health`, `/me`, `/conversations`, `/conversations/{id}`, `/conversations/{id}/messages`.

## 8. Database & data access

- `@mera/db`: initializes the Drizzle client, reads `DATABASE_URL`; contains **schemas/** (pgTable, camelCase quoted), **models/** (single-table CRUD), **repositories/** (complex queries, multi-table transactions); migration config (forward-only).
- Services in `apps/server` call models/repositories from `@mera/db`.
- Do not leak DB rows to the wire: repositories return domain types, services map to wire types in `@mera/types`.

## 9. Contracts & types

- `@mera/types`: independent domain model + wire contracts + zod schema for everything crossing a boundary (request, env, LLM integration response).
- One concept, one shape; check `@mera/types` before defining a new DTO.
- `import type` is a separate statement; no `import { X, type Y }`.

## 10. Config / env / logger

- `@mera/config`: parse env with zod (fail fast), structured logger, `AppError` class + `notFound`/`errorHandler`; expand `${VAR}` in `.env` (dotenv-expand); includes env for Better Auth (`AUTH_SECRET` — optional, Better Auth falls back automatically in dev), `JWKS_KEY`/`INTERNAL_JWT_EXPIRATION` for internal JWT, base URL, provider keys.
- Do not read `process.env` all over the place; everything imports from `@mera/config`.
- Connector/MCP env: `APP_URL` (public server URL; OAuth redirect `${APP_URL}/webapi/connectors/oauth/callback`, falls back to `AUTH_BASE_URL`), admin-default OAuth clients `GOOGLE_OAUTH_CLIENT_ID/SECRET`, `JIRA_OAUTH_CLIENT_ID/SECRET` (optional; users may override in Settings, see §11), `MCP_REGISTRY_URL` (default Official MCP Registry v0.1, no key), `MCP_REGISTRY_API_KEY` (private registry only), `MARKETPLACE_SYNC_ON_STARTUP`, `MARKETPLACE_SYNC_INTERVAL_HOURS`, `MCP_CONNECT_TIMEOUT_MS`, `MCP_TOOL_TIMEOUT_MS`, `MCP_MAX_OUTPUT_BYTES`, `MCP_SESSION_IDLE_TTL_MS`, `MCP_ALLOW_PRIVATE_NETWORK=false`, `MCP_STDIO_ENABLED=false`, `MCP_STDIO_ALLOWED_COMMANDS`, `MCP_STDIO_IDLE_TTL_MS`, `MCP_STDIO_MAX_PROCESSES`.
- Builtin filesystem env: `BUILTIN_FS_ENABLED=true`, `WORKSPACE_ROOT=./data/workspaces` (per-user subfolder), `FS_MAX_READ_BYTES`, `FS_MAX_WRITE_BYTES`, `FS_MAX_GREP_MATCHES`, `FS_MAX_LIST_ENTRIES`, `FS_WRITE_APPROVAL=true`.
- OAuth tokens/connector credentials use `BYOK_SECRET` (fallback `AUTH_SECRET` → `JWKS_KEY`) via `encryptSecret`/`decryptSecret`; never rotate it after connectors exist.
- Observability is **opt-in** (`ENABLE_TELEMETRY=1`, off by default): `@mera/observability` builds the OTel SDK (traces/metrics/logs) and HTTP/tRPC/pg/LLM/agent/tool instrumentation; the pino logger has a sink hook + trace/span id to bridge to OTel Logs. Only metadata is recorded, **never** prompts/completions/tool arguments/output/SQL/headers/API keys. The app sends OTLP to `otel-collector`; the collector fans out traces → Tempo + self-hosted Langfuse (OTLP, no Langfuse SDK), metrics → Prometheus, logs → Loki; Grafana reads all three. Details + compose overlay: `docs/observability.md`.
- Admin console env: `ADMIN_FRONTEND_URL` (default `http://localhost:5174`; allowed in CORS + Better Auth `trustedOrigins`), `ADMIN_EMAILS` (comma-separated bootstrap admins, combined with `users.role = 'admin'`).
- **Runtime configuration (admin console).** Settings that used to be `.env`-only can be overridden at runtime in `systemSettings` (`services/admin/settings.ts` registry). `main.ts` loads DB overrides with `loadAdminSettings(db)` **before** importing observability/host/storage/jobs/MCP so env-derived module config sees the effective values. Defaults are snapshotted from `env` at import; overrides mutate `env` sections (cast to mutable). Keys whose consumers read env at module init (MCP limits, marketplace schedule, R2, observability) are flagged `restartRequired`; the API returns the changed restart-required keys. Secret settings are encrypted with `encryptSecret` and never returned (`value: null`, `hasValue`, `maskedValue`). Malformed stored overrides are logged and ignored (env fallback). The admin API never exposes `.env` secrets; updating/resetting a secret cannot read the stored value back.
- **Admin console (`apps/admin`, port 5174).** Separate Vite SPA (`@mera/admin`) proxying `/trpc`, `/webapi`, `/api` → `localhost:3001`; auth via `better-auth/react`. Pages: **Overview** (aggregate stats: users, conversations/tokens/cost, messages by role + 14-day series, documents/files/KBs, agents, connectors/tools/status, agent runs/status, marketplace; SQL aggregates in `packages/db/src/models/adminStats.ts`), **Agents** (CRUD of deployment-shared agents: name, description, system prompt, and tool grants; seeds the default **Personal Agent** when no shared agent exists), **Configuration** (registry-driven form by groups, env/database badges, masked secrets, per-group save, per-field reset, restart-required banner), **Observability** (process/CPU/memory/uptime, DB ping latency, in-memory request metrics from telemetry middleware — bounded top 50 routes, background job statuses tracked in `services/jobs`, OTel config summary with no headers). tRPC router `admin` guarded by `adminProcedure` (session + `isAdminUser`): `me` (any session, reports `isAdmin`), `overview`, `observability`, `settings.list`, `settings.update`, `settings.reset`, `agents.list`, `agents.tools`, `agents.create`, `agents.update`, `agents.delete`.
- **Shared agents (admin-managed).** Rows in `agents` with `visibility = 'public'` are deployment-shared agents visible to every user through `agent.list`; user-created agents are `private` by default. Admin CRUD lives in `services/admin/agents.ts` and tool options come from built-in tools plus synced connector tools (`connector:<identifier>:<toolName>` grants, resolved per requesting user; `connector:<identifier>` keeps whole-connector grants). Chat turns resolve shared agents by id + `userId OR visibility = 'public'`, so users can select an admin-updated agent in the composer; edits appear on the next `agent.list` refetch.

## 11. AI runtime (TypeScript)

- AI runs in the TS process; **there is no Python backend**.

### `@mera/model-runtime` — model infrastructure (behavior)

Corresponds to Lobehub's `model-runtime`, including `fetch-sse` + `token-estimator` (not yet split out):

| Subtree      | Role                                                                                                                                                                                                                                                                                                  |
| ------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `core/`      | `ModelRuntime` (wrapper: lifecycle hooks, typed errors), `createOpenAICompatibleRuntime` + `createAnthropicCompatibleRuntime` (factories), `generateObject` (structured output via json_schema/tool call), `debug` (log namespace + raw dump), `stream`/`anthropicStream` (normalize chunks → events) |
| `providers/` | **one folder per provider** `providers/<id>/index.ts`, declares `params` (endpoint, transport quirks) then exports the runtime factory variable (`openaiRuntime`, `anthropicRuntime`, …); map `ProviderId` → factory in `providers/index.ts`                                                          |
| `errors/`    | `RuntimeError` + `RuntimeErrorType` + upstream error classification                                                                                                                                                                                                                                   |

OpenAI-compatible is the default path (`createOpenAICompatibleRuntime`); providers that speak the **Anthropic Messages API** use `createAnthropicCompatibleRuntime` (Anthropic, and the Anthropic-compatible routes of DeepSeek/MiniMax/Moonshot/Kimi). Vendor quirks live in the provider folder's `params` following Lobehub's structure: `chatCompletion.handlePayload` to normalize the body before sending, `chatCompletion.excludeUsage`/`noUserId` for transport quirks, `constructorOptions.defaultHeaders` for vendor fixed headers, `models.parse`/`transform` for catalogs of a different shape, `errorType` to change auth error classification (`invalidAPIKey`) and business fallback (`bizError`; context/rate/5xx errors still keep their own types), `generateObject` (`useToolsCalling`, `handleSchema`, `handlePayload`), `debug` (`chatCompletion`/`generateObject` enable raw dump); `contextPreFlight` added later.

`generateObject` runs on the provider's own `chat` stream: by default it sends `response_format: json_schema` then parses the JSON text; if the vendor rejects `json_schema`, it retries once with a forced tool call (`useToolsCalling: true` for DeepSeek; Anthropic always uses tool call). The result returns `{ object, usage }`; parse errors are `RuntimeError(ProviderError)` and **do not** include the model output. `debug` has two levels: the namespace `mera-model-runtime:<provider>:<capability>` enabled via `DEBUG=mera-model-runtime:*` only logs metadata; raw body/chunk dumps only run when `params.debug` returns true (providers use `providerDebug()` → enables the namespace `...:<capability>:raw`), the stream is `tee()`'d so the debug copy does not consume chunks from the real stream. Raw dumps contain prompt/output so must never be enabled in production; headers/API keys never go into logs.

**Payload / options boundary** (following Lobehub): `ChatPayload` is neutral intent (`reasoningEffort`, `thinkingBudget`, `toolChoice`, `responseFormat`, sampling, tools) — the provider translates it into vendor fields in `handlePayload`; `RequestOptions` is transport concerns (`signal`, `headers`, `user`, `metadata`, `onUsage`) and **must not** be serialized, unless the provider deliberately maps it (Anthropic puts `user` into `metadata.user_id`). `reasoningCapability(provider, model)` in `@mera/model-runtime` is the single source for each model's supported reasoning control (`effort` slider levels or a `toggle`), which the model catalog exposes to the composer; providers map `none` to their off semantics (DeepSeek `thinking.disabled`, OpenRouter `reasoning.effort: none`, Anthropic disabled/omitted thinking, OpenAI omitting the field; Google's OpenAI-compatible endpoint cannot return thought summaries while `reasoning_effort` is set, so the Google provider swaps it for `extra_body.google.thinking_config` with `thinking_level` on Gemini 3+ or `thinking_budget` on Gemini 2.5 and `include_thoughts: true`, and the stream normalizer routes content deltas flagged `extra_content.google.thought` to `reasoning` events). Lobehub splits payload by **capability** (`chat`, `createImage`, `createVideo`, `tts`, `asr`, `embeddings`, `generateObject`), not by modality inside chat — Mera keeps the same approach.

Reasoning capability is **declared by metadata, not guessed from the model id**: `ModelInfo` carries an explicit `supportsReasoning?: boolean` (alongside provider-published `reasoning?: ModelReasoning` such as OpenRouter), filled from live provider metadata, the models.dev catalog shard, or static `ModelCard.abilities` (`'reasoning'`). models.dev's `capabilities.reasoning` is mapped to the same effort slider / toggle shape (`effort`, `toggle`, `default`), and OpenRouter's `reasoning` object is ignored unless `supported_parameters` accepts a reasoning parameter. `toAvailable` only exposes `reasoning` when the model actually supports it; blanket fallbacks (Ollama/vLLM/DeepSeek every model) are removed. Requests that send a reasoning effort for a model without reasoning support have the effort ignored server-side. The web composer shows the effort control inside the expanded model picker footer (slider or switch) and a muted current-effort label beside the model name while the picker is closed; hover cards include reasoning details and dismiss on wheel/scroll; the selected model is sorted first when the picker opens.

`AIModelRuntime` is the interface each provider implements. **Every capability is optional** — `chat`, `generateObject`, `generateImage`, `generateVideo`, `textToSpeech`, `transcribe`, `decide`, `rerank`, `listModels` — a provider only declares what it serves; `ModelRuntime` turns missing methods into a `CapabilityNotSupported` error. Embedding is not yet in the runtime: the temporary integration is at `apps/server/src/integrations/ai/embeddings.ts`, to be redesigned following LobeHub before moving into `@mera/model-runtime`.

`listModels()` (learned from Lobehub): the runtime calls `GET {baseURL}/models` and returns **every** entry (`ModelInfo[]`) — no filtering, because one provider serves both chat and embedding/image/audio models. The runtime **does not cache** — the `aiProvider` service caches per `(userId, provider)` for 5 minutes and clears the cache when the user saves/deletes a key; on network error it logs and falls back to the static `KNOWN_MODELS` list. Most providers only return `{ id, created, owned_by }`; the OpenAI-compatible factory additionally accepts `models.parse(body)` for providers with richer catalogs — currently OpenRouter yields `architecture.input_modalities/output_modalities`, `pricing.prompt/completion/input_cache_read/input_cache_write`, `context_length`, `max_completion_tokens`, `created` and `reasoning`, converted to USD / 1M tokens; OpenRouter entries without `/api/v1/chat/completions` in `endpoints` (e.g. `:batch`) are skipped. For providers that don't publish metadata (OpenAI, Anthropic, Google, DeepSeek), the service loads the public **models.dev** catalog (`integrations/ai/modelsDev.ts`, MIT, 24h cache **per provider shard** of v2 `experimental/v2.0/providers/{id}.json`, falling back to the old copy on error) to fill in modalities/pricing/context/release/kind/reasoning for existing ids. Static cards in `@mera/model-catalog` still take priority over models.dev; live provider metadata takes priority over both. Before lookup, live ids are normalized: strip the `models/` prefix, the date suffix `-YYYYMMDD` / `-YYYY-MM-DD`, and variants like `:free`/`:beta`… to match card/models.dev. models.dev entries with `status: 'deprecated'` are hidden, and the same normalized model tail is hidden across providers (OpenRouter's shard is loaded as a retirement reference), so retired previews don't linger in the picker. The server layer classifies `type` from live metadata → models.dev `type` → id inference, sets `name` (static card → models.dev → normalized id), merges metadata into `AvailableModel`, then `GET /webapi/models` returns them grouped by provider for all model types.

BYOK: the runtime **does not** read env/DB, it only receives `{ apiKey, baseUrl }`. A service in `apps/server` reads the user's provider config (decrypting the key) then passes it down. **Provider API keys do not exist in `.env`**: `.env` only has `LLM_PROVIDER`/`LLM_MODEL` (default ranking in the composer) and the OpenRouter/Ollama/vLLM base URLs; all credentials come from the `aiProviders` table.

Principle: **does not** know HTTP, **does not** read DB, **does not** know tools/agents, **does not** hold vectors — it only "calls models".

### `@mera/model-catalog` — model data (static)

Corresponds to Lobehub's `model-bank`: `ProviderCard` + `ModelCard`, zero SDK (web can read it without pulling in adapters).

| Subtree             | Role                                                                                                                                                              |
| ------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `const/provider.ts` | `ProviderId` — identifier key shared with the runtime                                                                                                             |
| `providers/`        | `ProviderCard`: id, name, `defaultBaseUrl`, `showModelFetcher`, api key url — currently OpenAI, Anthropic, DeepSeek, OpenRouter, Google, Ollama, vLLM             |
| `models/`           | `ModelCard`: id, capabilities, `inputModalities`/`outputModalities`, context window, `maxOutput`, pricing (including `textInput_cacheRead`), `releasedAt`, `type` |

Boundary: **card = description, factory = behavior**. The catalog does not import the runtime; the runtime only imports `ProviderId` (and looks up cards when pricing/limits are needed). Adding a provider = adding a card + one entry in `providerRuntimeFactories` — the compiler enforces it, since the map is typed `Record<ProviderId, AIModelRuntimeFactory>`.

### `@mera/context` — context pipeline

Select/compact history, assemble system prompt + context before calling the model (Lobehub's `context-engine` pattern). Used by chat and agent; receives data via parameters, does not read DB.

### `@mera/agent-runtime` — loop engine (runs for EVERY chat turn)

Task-based, Codex-style loop. The "brain" is `PrimaryAgent` (decides the next task), the "engine" is `AgentRuntime` (executes one task per step). No DB access.

| Folder             | Contents                                                                                                             |
| ------------------ | -------------------------------------------------------------------------------------------------------------------- |
| `agents/`          | `PrimaryAgent` — stateless ReAct policy, guardrails, approval gate, tool execution mode                              |
| `agents/groups/`   | `HandoffRuntime`, `OrchestratorRuntime`, default `createToolSupervisor`, shared prompt helper                        |
| `agents/subagent/` | `createSubAgentTool` — exposes a host `SubAgentTransport` as a normal tool                                           |
| `scheduler/`       | `TaskScheduler` — runs tool jobs parallel (concurrency cap) or serial; reentrant, no deadlock                        |
| `executor/`        | `handleModelCall`, `handleToolCall`, `handleToolCallBatch`, `handoff`, `finish`, human-request executors, dispatcher |
| `core/`            | `AgentRuntime`, `AgentState`, `AgentEvent`, `Agent` interface, ports, tool registry, messages                        |
| `task/`            | `AgentTask` union + task results (replaces LobeHub's `instruction`)                                                  |
| `loop/`            | `runAgentLoop` + stop reasons                                                                                        |
| `transport/`       | README notes; host/port interfaces live in `core/ports.ts`                                                           |

| Role                 | Contents                                                                                                                                                                                                                                                                                                                                                                                    |
| -------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Task loop            | `handle_model_call` → (has tool_calls?) → `handle_tool_call` / `handle_tool_call_batch` → loop → `finish`                                                                                                                                                                                                                                                                                   |
| Tasks                | `handle_model_call`, `handle_tool_call`, `handle_tool_call_batch`, `handoff`, `request_approval`, `request_prompt`, `request_select`, `finish`                                                                                                                                                                                                                                              |
| Subagent             | `SubAgentTransport.execSubAgent(request, context)` wrapped by `createSubAgentTool`: normal tool call through `handle_tool_call` / batch; depth from `origin.depth` rejects nesting past `maxDepth`; request carries parent operation/conversation/agent/tool-call ids                                                                                                                       |
| Tool invocation      | via the **tool registry** (interface + registration); concrete tools provided by the service                                                                                                                                                                                                                                                                                                |
| Tool retry / failure | optional `ToolRetryPolicy` on the tool transport; blocked, failed and non-retryable calls become error tool results so the model can recover                                                                                                                                                                                                                                                |
| Batch tools          | `handleToolCallBatch` runs multiple calls through the scheduler (parallel or serial); results stay in model order                                                                                                                                                                                                                                                                           |
| Async tools          | tool returns `status: 'pending'` → state parks in `waiting_for_async_tool` with `pendingToolBatch` → `resumeAsyncTool` merges results and continues                                                                                                                                                                                                                                         |
| Human-in-the-loop    | approval gate before dangerous tools; `waiting_for_human` + `resume`                                                                                                                                                                                                                                                                                                                        |
| Step control         | step budget, timeout, max rounds, anti tool-loop                                                                                                                                                                                                                                                                                                                                            |
| Context compaction   | inline in `handle_model_call` when the context port asks for it (host `compact` transport; `/compact` slash command compacts persisted chat history)                                                                                                                                                                                                                                         |
| Usage aggregation    | collect token/cost for the whole turn (per-call numbers supplied by `@mera/model-runtime`)                                                                                                                                                                                                                                                                                                  |
| Events               | `AgentEvent` stream for UI (task start/end, text, reasoning, tool, tool_retry, tool_blocked, tool_pending, handoff, agent_call, agent_result, human, done, error)                                                                                                                                                                                                                           |
| Handoff              | `HandoffRuntime`: sequential agents share one transcript, usage and step count; models transfer via generated `transfer_to_<agentId>` tools until `maxHandoffs` / `maxSteps`                                                                                                                                                                                                                |
| Orchestrator         | `OrchestratorRuntime`: supervisor decision loop (`call_agent`, `parallel_call_agents`, `delegate`, `exec_async_task`, `batch_exec_async_tasks`, `finish`); workers run on cloned group history and merge messages/usage/cost/tool records; `TaskScheduler` runs parallel broadcasts/tasks; `createToolSupervisor` is the default LLM-backed supervisor using the `orchestrator_decide` tool |

The runtime transport for automatic context compaction is named `compact` (`CompactTransport`, `needsCompact`, `compactCount`, `compact_complete`/`compact_error`); the host decides the model/strategy. The manual `/compact` slash command runs the preset summarization path in `services/chat/compact.ts` directly against `@mera/model-runtime`.

The package exposes sub-agent, handoff and orchestrator modes, but the server
HTTP surfaces still run a single `PrimaryAgent` turn; multi-agent configuration
and API wiring are not added yet.

No DB access; uses `@mera/model-runtime` to call models, `@mera/context` to build context, `@mera/prompts` templates. Contains no concrete tools.

**`/compact` slash command**: handled in `services/chat/stream.ts` + `services/chat/compact.ts`, not through the agent loop. It streams a handoff summary from the selected model (no tools), saves it as an assistant message with `metadata.compact` and in `conversations.historySummary`, emits a `compacted` SSE frame with the summary call's token usage, and drops everything before the latest summary from future model history. The composer's slash menu only offers `/compact` (white menu, gray hover/active row); the web UI renders the summary message followed by a centered `Session compacted · … in · … out` divider.

**Every chat turn goes through the runtime** (like Lobehub). The difference is not "whether there is an agent" but **Chat Mode** (a per-conversation flag):

- **Chat mode**: tools off, no memory/runtime env → the loop is only `call_llm → finish`.
- **Agent mode**: tools + memory + runtime env on → the agent works autonomously.

A chat turn passes through: `api/trpc/chat` (or `api/webapi/chat` for SSE) → `services/chat` → `@mera/agent-runtime` → `@mera/context` (build context) → `@mera/model-runtime` (call model, stream) → `services/chat` saves to `@mera/db`.

**Exception — preset tasks** (title generation, translation, language detection, summarization, structured output): call `@mera/model-runtime` directly, **not** through the agent runtime.

### Tooling layer (`@mera/tools`, `@mera/tool-runtime`, `@mera/mcp`, `@mera/connectors`)

Every tool — builtin, native connector, MCP — executes through one gateway. Packages stay DB-free and never import `apps/*`.

| Package | Responsibility |
| --- | --- |
| `@mera/tools` | Pure contract + registry: `ToolDescriptor` (wire name, displayName, description, JSON Schema parameters, `source: builtin\|mcp\|connector`, `sourceId`, `originalName`, `permission: auto\|needs_approval\|disabled`), `ToolSource` interface (`listTools` + `createHandler`), `ToolResult`, typed `ToolSourceError`, wire-name helpers `${sourceId}____${toolName}` (invalid/long segments hashed `MD5HASH_…`), default-permission manifest helpers. `@mera/agent-runtime` and `@mera/builtin-tools` depend on it (agent-runtime re-exports for compatibility). |
| `@mera/tool-runtime` | Single execution gateway, wired by `apps/server` with tool sources injected. `buildTurn(ctx, grants)` resolves grants (builtin names or `connector:<id>` expanded from `connectorTools`, skipping `disabled`), produces per-turn `ToolRegistry` + approval predicate for `PrimaryAgent.requireApprovalFor`. `execute()` checks policy, runs `beforeExecute` hook (used for token refresh), validates args, enforces timeout/AbortSignal, normalizes MCP content blocks (text + artifacts), maps errors, emits metadata-only OTel spans/logs; never logs args/output/tokens. |
| `@mera/mcp` | MCP **client only** using `@modelcontextprotocol/sdk`: `McpClientManager` with `StreamableHTTPClientTransport` and `StdioClientTransport`; SSRF-safe fetch (HTTPS, private/loopback/link-local blocked unless `MCP_ALLOW_PRIVATE_NETWORK`), session cache keyed by owner + endpoint + auth fingerprint, idle TTL, one stale-session retry, `tools/list_changed` invalidates cache, typed errors. Stdio is gated by `MCP_STDIO_ENABLED` + command allowlist (default off for hosted; opt-in for self-host single-user) with curated env (never spreads `process.env`), pre-check spawn, kill idle. OAuth helpers: RFC 9728 → RFC 8414 discovery, PKCE, client resolution order **pre-registered client → CIMD (public HTTPS `APP_URL` only) → DCR (RFC 7591)**. |
| `@mera/connectors` | Static catalog + marketplace curated entries + native adapters for Google Workspace (`calendar`, `gmail`, `drive` — incremental scopes, `access_type=offline`, `prompt=consent`, timezone-aware calendar tools) and Jira (OAuth 2.0 3LO via `accessible-resources` cloudId, or API token). Pure OAuth helpers (`buildAuthorizationUrl`, `exchangeCode`, `refreshToken`, `revokeToken`, token normalization keeping old refresh token). Adapters implement `ToolSource` and receive a `getAccessToken()` callback from the server; write/delete tools default to `needs_approval`. |
| `@mera/builtin-tools` | Concrete builtin `ToolSource`: `calculator`, `current_time`; **filesystem** tools (`list_files`, `glob_files`, `grep_files`, `read_file` auto; `write_file`, `edit_file`, `delete_file` `needs_approval`, sandboxed under `WORKSPACE_ROOT/<userId>`, symlink/traversal/binary/size guards, atomic writes, unified diff); **discovery** tools (`search_tools`, `get_tool_details`, `activate_tools`) for progressive disclosure. |

**OAuth client ownership (native Google/Jira).** Default is the deployment admin client from env (Composio-style: users just click Connect). Users may additionally configure their own OAuth client (client ID/secret) in Settings → Connectors; the secret is encrypted with `encryptSecret` and never returned to the browser. Resolution order when starting authorization: **user's own client (if configured) → admin env client → error "OAuth client not configured"**. Both native connectors and custom MCP connectors share the single callback route `GET /webapi/connectors/oauth/callback`; `state` is one-time, TTL 10 minutes (`oauthStates`), and tokens are stored encrypted per user/connector. Google/Atlassian do not support CIMD/DCR, so their client must be pre-registered; for custom MCP servers the client resolution follows the LobeHub order above.

**Connector sync & token refresh.** Install creates a `connectors` row (`native | mcp_http | mcp_stdio`); OAuth completes at the callback, then tools are synced into `connectorTools` from the native manifest or `listTools()`. Sync updates manifest fields only and never overwrites a user-adjusted `permission`; removed server tools are deleted (or tombstoned when referenced). Before each tool call and via background job, `ensureFreshToken` refreshes tokens expiring within 60s under a DB `refreshState` lock (prevents double-spend of rotating Jira refresh tokens); `invalid_grant` sets `status='error'` and the UI shows Reconnect. Agent grants reuse `agents.plugins`: plain names for builtin tools and `connector:<connectorId>` to include that connector's enabled tools.

**Marketplace.** `services/marketplace` syncs the free Official MCP Registry (`GET /v0.1/servers?version=latest`, cursor pagination, `updated_since`) into `marketplaceServers` on startup + interval + manual refresh, behind a `MarketplaceSource` interface (swappable via `MCP_REGISTRY_URL`). Local search covers title/description/name; curated entries (native Google/Jira, popular MCP servers) rank first. A registry entry offers either a remote install (`remotes[]` streamable-http → `mcp_http`) or a package install (`packages[]` stdio → `mcp_stdio` with `npx`/`uvx`/`docker` command derived from runtime hint, input schema/env vars, secrets encrypted). Stdio entries stay visible but cannot run when stdio is disabled. Custom MCP (URL + headers or pasted `mcpServers` JSON) is also supported.

**Approval flow.** When a tool is `needs_approval`, `PrimaryAgent` raises `request_approval` and the runtime parks in `waiting_for_human`. The server persists the run (`agentRuns` table: serialized `AgentState` + `pendingRequest`, expiry) and emits an SSE `approval_required` event; the web client shows Approve/Reject and calls `chat.resolveApproval`. Approve resumes the runtime and runs the tool; Reject returns a "blocked by user" tool result so the model can recover.

**MCP Server is out of scope**: Mera only acts as an MCP client and manages server connections; it does not expose itself as an MCP server.

### Others

- `@mera/file`: document parsers (pdf/docx/xlsx/pptx + text) for knowledge.
- **`@mera/rag`**: chunking + vector store (pgvector) + retrieval. Uses the server embedding integration (`integrations/ai/embeddings.ts`) to generate vectors until the embedding capability is redesigned in `@mera/model-runtime` following LobeHub; RAG **does not** call models itself.
- RAG/embedding/OCR: built in-house (parser + pgvector) — see §15.

### Knowledge pipeline (upload → parse → chunk → embed)

Like LobeHub but compact for a single process:

1. **Upload** (`POST /webapi/knowledge/documents/upload`, multipart field `files`) → write bytes to object storage (local `data/uploads` or R2), dedupe by sha256 via `globalFiles`, then create `files` + `documents` (`sourceType='file'`).
2. **Background run** (`services/knowledge/pipeline.ts`): `parse` (`@mera/file`) → `chunk` (`@mera/rag`) writes `chunks`/`documentChunks` (task `chunking`), then `embed` (OpenAI-compatible via `integrations/ai/embeddings.ts`) writes `embeddings` (task `embedding`). Each step is an `async_tasks` row.
3. Pipeline status lives in `documents.metadata` (`embeddingStatus`/`embeddingError`/`chunkCount`) so the frontend can poll via `knowledge.documentGet`.

Like LobeHub, each step is an `async_tasks` row and is triggered via the **HTTP async router** (server-to-server) rather than running inside the upload request: internal route at `apps/server/src/api/webapi/async.ts` (`POST /webapi/async/knowledge/{chunk,embed}`), authenticated with an **internal RS256 JWT** (`Authorization: Bearer`, signed from `JWKS_KEY`, TTL `INTERNAL_JWT_EXPIRATION` default `30s`) — fully separated from `AUTH_SECRET` like LobeHub. The server signs the token in `services/knowledge/trigger.ts` and calls `INTERNAL_APP_URL`. The `chunk` endpoint parses then chunks, then calls the `embed` endpoint itself. Unlike LobeHub: Mera runs in a single process (no separate worker yet), so the async router only splits the request, not the process.

Storage uses a shared `S3`-compatible adapter (local + R2) at `apps/server/src/common/storage/`.

### Retrieval (RAG query path)

1. `knowledge.search` (tRPC, requires login) — input `{ query, documentIds?, topK?, minScore? }`. `services/knowledge/retrieval.ts` generates a vector for the question (`@mera/model-runtime`), fetches the nearest chunks from pgvector (`searchChunks`, cosine `<=>`), then ranks and trims (`@mera/rag`).
2. **Inject context into chat**: a chat turn can carry `documentIds`; the server retrieves chunks from those documents, builds a reference block (`@mera/context`), joins it into the system prompt (`@mera/agent-runtime`), and returns chunks as source citations.

Unlike LobeHub: LobeHub stores document–conversation relations in a table (`topicDocuments`) and retrieves accordingly; Mera v1 passes `documentIds` per turn and retrieves directly (the `conversation_documents` table is already scaffolded, to be wired in later when "pinned attachment" per conversation is needed).

### Chat turn (SSE)

`POST /webapi/chat/completions` (SSE, requires login) saves the user message, builds RAG context if `documentIds` are present, runs the turn through `@mera/agent-runtime` (the model comes from `provider`/`model` in the body — validated against `GET /webapi/models`, accepting only `type: 'chat'` — if absent it uses the env default, always with the user's BYOK key), then saves the answer message along with the `model` used. `agentId` optionally attaches a user agent to the conversation (`conversations.agentId`) and passes the agent's `instructions` into the runtime; `null` is the default assistant. Every chat turn grants the built-in `calculator` tool from `@mera/builtin-tools` (union with the agent's own tools) so tool calling can be exercised end to end; the server registry maps tool names to definitions, and `tool_call`/`tool_result` events flow into the activity timeline.

SSE events: `{chunk}`, `{thinking, activityId?}`, `{activity}`, `{title}`, `{sources}`, `{done, fullResponse, sources, activities}`, `{error}` — the original chat events stay compatible and activity frames are additive. `{activity}` is an upsert of one normalized timeline item (`AssistantActivity`: `thought` with `text`/`durationMs`, or `tool` with `name`/`args`/`output`/`status`/`durationMs`/`attempts`), produced by `services/chat/activity.ts` (`AssistantActivityCollector`) from runtime events; tool output is truncated to 16k chars before streaming or persisting. `{thinking}` streams reasoning deltas and references the thought item via `activityId`. The same timeline is persisted in `messages.metadata` (`thinking`, `thinkingDuration`, `activities`, plus `sources`) and hydrated onto the `ChatMessage` by `chat.history`, so the web client can replay the summary line and per-item timeline after reload; legacy messages with only `thinking` still render the old `ThinkingBlock`.

Failures: the LLM transport retries retryable provider errors (`RateLimit`, `ProviderUnavailable`, `ProviderError`) up to 3 times with exponential backoff; when a turn still fails, the server maps provider failures to a readable `{error}` frame and has not persisted the failed assistant message. The web client keeps any partial answer (activities closed as `interrupted`), shows the error inline with a **Retry** action, and posts the same turn with `retry: true`; the server then reuses the last matching user message instead of inserting a duplicate, so only one user message stays in history.

(Previously the chat turn was served by the Python service; now ported to TS.)

## 12. Lobehub → Mera directory mapping

| Lobehub                                                   | Mera                                              | Notes                                                       |
| --------------------------------------------------------- | ------------------------------------------------- | ----------------------------------------------------------- |
| `apps/server/src/{routers,services,modules,utils}`        | `apps/server/src/{api,services,modules,utils}`    | routers grouped into `api/{trpc,webapi,rest}` by transport  |
| `src/` (Next + SPA)                                       | `apps/web/src/`                                   | frontend by `modules/` (no `features/`)                     |
| `src/app/(backend)/webapi`                                | `apps/server/src/api/webapi/`                     | Hono route replaces Next route handler                      |
| `packages/database`                                       | `packages/db`                                     | renamed (schemas/models/repositories centralized)           |
| `packages/trpc`                                           | `packages/trpc`                                   | keep                                                        |
| `src/auth.ts` + `src/libs/better-auth/`                   | `packages/auth`                                   | Better Auth config + Drizzle adapter + client               |
| `packages/types`                                          | `packages/types`                                  | keep                                                        |
| `packages/const`                                          | `packages/const`                                  | keep                                                        |
| `packages/utils`                                          | `packages/utils`                                  | keep                                                        |
| `packages/file-loaders`                                   | `packages/file`                                   | document parsers                                            |
| `server/modules/ContentChunk` (+`services/chunk`)         | `packages/rag` + `services/knowledge/pipeline.ts` | chunking + pipeline                                         |
| `server/modules/S3`                                       | `apps/server/src/common/storage`                  | object storage adapter (local + R2)                         |
| `packages/prompts`                                        | `packages/prompts`                                | keep                                                        |
| `packages/model-runtime` (+`fetch-sse`,`token-estimator`) | `packages/model-runtime`                          | keep name; group `fetch-sse`/`token-estimator` into `core/` |
| `packages/model-bank`                                     | `packages/model-catalog`                          | split out: static data, zero SDK                            |
| `packages/context-engine`                                 | `packages/context`                                | split out from `ai`                                         |
| `packages/agent-runtime`                                  | `packages/agent-runtime`                          | keep                                                        |
| `packages/openapi` (+`sdk`)                               | `packages/openapi` (+`sdk` later)                 | keep                                                        |
| `packages/business-server`                                | `apps/server/src/services/`                       | Mera doesn't need the cloud business split yet              |
| `packages/app-config` + `packages/env`                    | `packages/config`                                 | merged                                                      |
| path aliases `@/database/*`, `@/types/*`…                 | aliases `@mera/*`                                 | via root tsconfig                                           |

## 13. Migration roadmap

| Phase | Work                                                                                                                                              | Verification gate                            |
| ----- | ------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------- |
| 1     | Rewrite `docs/conventions.md` + `REPO-RULES.md` following Lobehub; align this document                                                            | consistent docs                              |
| 2     | ✅ Scaffold pnpm workspaces + tsconfig aliases; move `src/`→`apps/web`, `backend/`→`apps/server`, `shared/`→`packages/types`; switch host to Hono | `pnpm -r typecheck` + web/server build green |
| 3     | `packages/db` + `packages/config`; extract schema/model/repository from modules into packages                                                     | existing DB tests pass                       |
| 4     | ✅ `packages/auth` (Better Auth) + `packages/trpc`: init/context/middleware; mount `/trpc` + `/api/auth/*`                                        | `user` router runs end-to-end via client     |
| 5     | ✅ Migrate each capability: **user ✅ chat ✅ knowledge ✅ agent ✅** (routers + services)                                                        | capability spec green after each             |
| 6     | ✅ `packages/openapi`: Public REST `/api/v1` (health/me/conversations/messages)                                                                   | OpenAPI 3.1 spec + e2e with API key          |
| 7     | ✅ Clean up old Express controllers (Hono keeps everything)                                                                                       | `pnpm -r typecheck` + tests green            |

### User Memory (post-migration feature — run by stage, see §3.6 data-model)

| Stage | Work                                                                                                          | Verification gate |
| ----- | ------------------------------------------------------------------------------------------------------------- | ----------------- |
| M1    | Core schema: `userMemories` + `userMemoryOperations` + HNSW index                                             | ✅                |
| M2    | Structure layer: identities / preferences / activities / contexts / dossiers / entities / entityNames / edges | ✅                |
| M3    | Persona: `userMemoryPersonaDocuments` + histories                                                             | ✅                |
| M4    | `services/memory`: extract / consolidate / recall / entity-resolve                                            | ✅                |
| M5    | Hook recall into `@mera/context` + `AgentRuntimeConfig.memoryContext` (chat + agent turn)                     | ✅                |
| M6    | Router `memory.*` + review queue                                                                              | ✅                |
| M7    | Settings (`user_settings.memory` + `agents.chatConfig.memoryEnabled`) + panel `modules/memory`                | ✅                |
| M8    | Tests + e2e + docs update                                                                                     | ✅                |

Memory recall runs when the user enables memory, or the conversation's agent enables it (`chatConfig.memoryEnabled`).
Extraction runs in the background via the async router after the chat turn when the user has enabled it; it also resolves entities and writes
`mentions` edges into the graph. Memory Agent chat is at `/webapi/memory/chat`. Remaining: periodic contexts/dossiers regrouping and the persona writer.

### Tools, connectors, MCP, marketplace & reasoning (run by phase)

| Phase | Work | Verification gate |
| ----- | ---- | ----------------- |
| P0 | Update `docs/architecture.md` + `docs/data-model.md`; spike MCP SDK (connect/list/call), Official MCP Registry API, Google/Jira OAuth callback; verify Google Workspace MCP policy timeline (Feb 2027) and models.dev reasoning field | docs consistent; spike runs; schema agreed |
| P1 | New `@mera/tools` + `@mera/tool-runtime`; refactor `@mera/agent-runtime`/`@mera/builtin-tools`/server to use them without behavior change; filesystem builtin tools; reasoning metadata source + backend gating (models.dev/live/Ollama `/api/show`/static cards; remove blanket fallbacks) | existing tests + typecheck green; new tool/fs/reasoning tests |
| P2 | DB `oauthClients`, `connectors`, `connectorTools`, `oauthStates`, `agentRuns`; `services/connector` + Google OAuth + admin env client/user override + callback; native Google Calendar adapter; approval host flow (SSE + resume + UI); tRPC connector; Settings → Connectors | OAuth/token/sync/approval tests; mocked e2e "book meeting" |
| P3 | `@mera/mcp` client (HTTP + gated stdio + OAuth helpers); generic MCP connector; `marketplaceServers` + Official Registry sync; Marketplace UI + custom MCP install | MCP client tests against mock server; install → sync → call tool |
| P4 | Native Gmail, Drive, Jira adapters + incremental scopes; discovery builtin tools (`search_tools`, `get_tool_details`, `activate_tools`) + `AgentState.activatedTools` dynamic validation/prompt injection | adapter tests; activation tests |
| P5 | Background token refresh + marketplace sync jobs; curated marketplace entries; observability polish; optional external registry/Composio source | refresh/sync tests; metadata-only traces |

### Admin console (port 5174, separate app)

| Phase | Work | Verification gate |
| ----- | ---- | ----------------- |
| A1 | `systemSettings` schema + migration (`0006_admin_system_settings`), `admin` service (settings registry, access, stats, observability), `admin` tRPC router, `ADMIN_EMAILS`/`ADMIN_FRONTEND_URL`, CORS/Better Auth origins, startup load order in `main.ts` | settings service + admin router tests |
| A2 | `apps/admin` SPA: Overview, Configuration, Observability pages; root `dev:admin` + `dev:all` scripts; docs update | typecheck + admin pages render against local server after migration |
| A3 | Admin **Agents** CRUD (shared `visibility = 'public'` agents, default Personal Agent seed) + tool-picker catalog (`connector:<identifier>:<toolName>` grants, per-user connector resolution) + user composer shows shared agents with updated prompt/tools | admin agent service/router tests; web typecheck; user side lists and runs shared agent |

## 14. Deviations & tradeoffs

- **pnpm + workspaces**: biggest toolchain churn (drop `package-lock.json`, add `pnpm-lock.yaml`). In return: per-package build/typecheck, clear dependency boundaries.
- **Hono host instead of Express** (and instead of Lobehub's Next route handler): one HTTP shell for all 3 surfaces, `@hono/trpc-server` + `hono-openapi` using Lobehub's exact tooling for public REST. In return: drop the existing Express setup (small, low churn).
- **Router names by transport** `api/{trpc,webapi,rest}` instead of Lobehub's `routers/` + `router-hono/` — the name immediately tells which is tRPC / webapi / REST.
- **OpenAPI spec**: built with zod (`z.toJSONSchema`) + Scalar via CDN instead of `hono-openapi`/`@scalar/hono-api-reference` — fewer dependencies, same result (3.1 spec + UI).
- **Frontend by module** `apps/web/src/modules/<cap>` instead of Lobehub's `src/features/` — module names match backend capabilities.
- **No copying Lobehub code**: the repo is under the _LobeHub Community License_ (Apache 2.0 + conditions); distributing derivative work from their code requires a commercial license. Mera **learns the architecture then writes its own**, no vendoring → avoids this constraint.
- **Public REST v1** must stay stable for the long term (add-only, non-breaking) — requires versioning discipline from the start.

## 15. Open decisions

1. `packages/sdk` — generate the SDK in phase 6 or wait until there are consumers?
2. Auth: which Better Auth plugins to enable first (email/password, apiKey, magicLink, SSO)?
3. RAG/embedding/OCR (old Python) — replace with TS (parser + pgvector) or use external services?
4. ✅ Self-built AI layer: `@mera/model-runtime` (OpenAI-compatible factory; first adapters: deepseek/openai/openrouter) + `@mera/model-catalog` (static cards).
5. ✅ MCP scope: client + server connections only; Mera does not expose an inbound MCP server.
6. ✅ Marketplace source: Official MCP Registry (free, no key; Smithery API shut down Oct 2026), cached in DB, curated entries layered first.
7. ✅ Native connectors for Google Workspace (Calendar first, then Gmail/Drive) + Jira with OAuth 2.0; stdio supported but gated (`MCP_STDIO_ENABLED=false` by default).
8. ✅ OAuth clients: deployment admin env client is the default; users may configure their own client in the UI (user client takes precedence, admin client is the fallback).
9. ✅ Admin console: separate app on port 5174; bootstrap admins via `ADMIN_EMAILS` env plus `users.role = 'admin'`; runtime config including secrets stored in `systemSettings` (secrets AES-256-GCM encrypted, write-only over the API).

## 16. Reference architecture from Lobehub (learn to build our own)

Lobehub is an **architecture reference**, not a package source. Mera **does not copy/vendor their code** (see §14) — we learn how they organize and then write our own. Surveyed `canary` 2026-12-08.

### Patterns to learn and apply

| Source (Lobehub)                             | Pattern                                                                                                                 | Mera builds                                             |
| -------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------- |
| `apps/server/src/{routers,services,modules}` | thin router + service logic + DB-free module                                                                            | `apps/server/src/{api,services,modules}`                |
| `packages/trpc`                              | `initTRPC` once; context contains auth/db/service; middleware `userAuth`/`databaseError`/`upstreamError`                | `packages/trpc`                                         |
| `src/libs/better-auth` + `src/auth.ts`       | Better Auth `defineConfig` + `drizzleAdapter` (shared schema) + plugins; `userAuth` middleware only checks `ctx.userId` | `packages/auth`                                         |
| `packages/database`                          | split schema / model (single-table CRUD) / repository (cross-table)                                                     | `packages/db`                                           |
| `packages/model-runtime`                     | one adapter per LLM vendor behind a common interface (`AIModelRuntime`), stateless                                      | `packages/model-runtime`                                |
| `packages/model-bank`                        | static provider/model registry, separated from behavior                                                                 | `packages/model-catalog`                                |
| `packages/agent-runtime`                     | plan–execute state machine, tool call, human-in-the-loop                                                                | `packages/agent-runtime`                                |
| `packages/context-engine`                    | context processing pipeline (select/compress history)                                                                   | `packages/context`                                      |
| `packages/token-estimator`                   | token estimation per provider                                                                                           | `packages/model-runtime` (not split yet)                |
| `packages/fetch-sse`                         | SSE streaming                                                                                                           | `packages/model-runtime` (`core/stream`) / `api/webapi` |
| `packages/file-loaders`                      | document parser separated from OCR                                                                                      | `@mera/file` (new) / knowledge service                  |
| `packages/openapi`                           | Hono app + generated OpenAPI spec, API key auth                                                                         | `packages/openapi`                                      |

### Docs worth reading in their repo

- `docs/development/basic/architecture.mdx` — layer overview.
- `docs/development/basic/folder-structure.mdx` — folder layout.
- `docs/development/basic/feature-development.mdx` — 7-layer table + workflow for adding a feature.
- `docs/development/api/*` — public REST standards (envelope, error codes, versioning).
- Code to study the patterns: `packages/trpc/src/lambda/{init,context}.ts`, `packages/{model-runtime,agent-runtime}/src`, `apps/server/src/routers/lambda/index.ts`.

## 17. Host framework — Hono (decided)

**Decision (2026-12-08): use Hono** as the single HTTP host for all three surfaces.

Reasons:

- One shared middleware chain (auth/requestId/rate-limit/log/error) for `/trpc`, `/webapi`, `/api/v1`.
- `@hono/trpc-server` mounts tRPC; `hono-openapi` + zod generates OpenAPI for public REST — the exact tool set Lobehub uses for `/api/v1`.
- Built-in SSE support (`streamSSE`) for chat streaming; runs on Node (`@hono/node-server`) as well as edge.
- tRPC isn't tied to a framework (`fetch` adapter), so changing hosts doesn't touch router/procedure code.

Tradeoffs: drop the current Express setup; the Hono ecosystem is smaller than Express; error formats still differ by surface (tRPC `TRPCError` vs REST envelope) — we can unify **shell + middleware + zod validation**, but not **response format** (intentional).

### 17.1 Phase 2 transition (actually being built)

The transition period (Phase 2–5) used to run **one Node server** serving both Hono (new surfaces) and legacy Express (`/api/v1`). Phase 7 removed the Express branch: `host.ts` now has only **Hono** for all surfaces (`apps/server/src/api/`), and `/api/v1/health` moved to `api/rest/health.ts`. `@mera/openapi` (public REST) is still **not mounted** — reserved for Phase 6.

### 17.2 Scaffold built (Phase 2, 2026-12-08)

- **pnpm** (`corepack pnpm`), workspace `apps/*` + `packages/*`; the root `package.json` is a pure workspace root.
- **tsconfig**: one `tsconfig.base.json` at the root (paths `@mera/*`, no `packages/tsconfig`); each package extends it.
- **`.npmrc`**: `public-hoist-pattern[]=@types/*` — required for `react-icons` to resolve `React.SVGAttributes` under the pnpm layout.
- **Packages**: `types` (from `shared/`) + skeleton `const|utils|config|db|auth|trpc|ai|context|file|prompts|agent-runtime|openapi` (no content yet).
- **Host**: `apps/server/src/host.ts` (one Node server). Phase 2–5 ran Hono + legacy Express in parallel; Phase 7 removed Express, Hono keeps everything (`express` dep removed).
- **Outstanding**: update `Dockerfile`/`nginx.conf`/`docker-compose*.yml`/`deploy.sh` to point at `apps/web`/pnpm; update `CLAUDE.md`+`README.md` (still describes the old layout); `@mera/db` per `docs/data-model.md`; refactor frontend `src/components|services|pages` → `src/modules/<cap>` (Phase 5).
