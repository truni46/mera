# Mera Conventions

> Updated 2026-12-08. Replaces the earlier LibreChat-based version.
> Based on the architecture & docs of [lobehub/lobehub](https://github.com/lobehub/lobehub) @ `canary`,
> adapted for Mera's Vite + Hono + PostgreSQL stack.
> Overall architecture: `docs/architecture.md`. Rules with evidence: `REPO-RULES.md`.

When this document conflicts with older notes, this document wins.

## Layout

See `docs/architecture.md` §4. Summary:

```
apps/web/         # Vite React SPA: src/modules/<cap>, components/, libs/, routes/
apps/server/      # Hono host: api/{trpc,webapi,rest}, services/, modules/
packages/         # @mera/* : types, const, utils, db, config, auth, trpc, ai, context, file, prompts, agent-runtime, openapi
```

Dependency rule: `apps/*` → `packages/*`. Packages **do not** import `apps/*`. Capabilities do not read each other's repositories/schemas (only via `services/<cap>/index.ts`). There is no Python AI backend — AI is TS (see `docs/architecture.md` §11).

## Naming

- Functions/variables/methods: **camelCase**. Classes/types/components: **PascalCase**.
- Technical packages: `@mera/<name>` (lowercase, one word when possible). Domain capabilities are **not** packages — they are the directory pair `api/trpc/<cap>` + `services/<cap>`.
- Files: **the shortest name possible** — ideally one word; the directory already carries the context, so don't stuff it back into the name (`chat/create.ts`, not `chat/conversationCreateService.ts`). Avoid redundant suffixes (`Service`, `Repository`, `Handler`) in file names. React components: PascalCase (`ChatMessage.tsx`). (This is one point kept from LibreChat practice, and it matches Lobehub: `packages/trpc/src/lambda/{init,context}.ts`.)
- Model files: camelCase singular (`conversation.ts`).
- DB columns: keep camelCase in double quotes (`"userId"`, `"createdAt"`); do not use snake_case.
- tRPC router: one file per domain, exporting one router object (`agentRouter`).

## Module structure (capability = directory convention)

A capability spans the standard directories, **not a separate package** (just like Lobehub):

```
apps/server/src/
├── api/
│   ├── middleware/            # shared Hono middleware: requestId, cors, error, rate-limit, session
│   ├── trpc/<cap>/index.ts    # tRPC router + procedure handler  → /trpc
│   ├── webapi/<cap>/          # Hono route + handler (SSE/file)  → /webapi
│   └── rest/                  # mount Public REST v1 (spec in @mera/openapi)  → /api/v1
├── services/<cap>/index.ts    # business logic + DB access (does not touch req/res)
├── modules/<name>/            # modules that don't touch DB (e.g. pure engine)
└── utils/
# every directory above has __tests__/ next to it (no scattered *.test.ts)

packages/db/src/
├── schemas/<entity>.ts        # pgTable (Drizzle), camelCase quoted
├── models/<entity>.ts         # CRUD for a single table
└── repositories/<name>.ts     # complex, cross-table queries
```

Technical packages (`@mera/types|const|utils|db|config|auth|trpc|ai|context|file|prompts|agent-runtime|openapi`) only hold shared things; **domain logic lives in `apps/server/src/services`**.

- **Never-nesting**: early return, small functions, flat branches.
- **Functional first**: pure functions + immutable data; `map/filter/reduce`. Use classes only when encapsulating state is truly needed (provider, connection).
- **One responsibility per file**: split a service when it takes on a second responsibility; do not create an empty file for a one-line op.
- No dynamic imports except for cold paths.
- Don't repeat logic: extract to `@mera/config`, `@mera/types` — parameterize, don't copy.

## TypeScript

- `strict: true`. No `any`. Limit `unknown`/`Record<string, unknown>`/`as unknown as T` — usually a sign of a missing type.
- Explicit types for exported functions; inferred types for local variables.
- Check `@mera/types` before defining a DTO. One shape per concept.
- Use `zod` for everything crossing a boundary (env, body, integration responses); infer types from schemas.
- `import type` is a separate statement — not `import { X, type Y }`.
- Path alias `@mera/*` points into `packages/*` (see root tsconfig); don't import across packages with long relative paths.

## Backend

- **Thin routers**: validate input with zod, check permissions, call the service. No business logic in routers.
- Middleware separated from handlers: HTTP middleware in `api/middleware/` (Hono: requestId/cors/error/rate-limit/session); tRPC middleware in `@mera/trpc`; REST middleware in `@mera/openapi/src/middleware/`.
- The HTTP host is **Hono** (`apps/server/src/api/app.ts`): tRPC at `/trpc` (`api/trpc/`), webapi at `/webapi` (`api/webapi/`), public REST at `/api/v1` (`api/rest/` mounts `@mera/openapi`). No Express.
- Services **do not** receive `req/res`; if they need the caller, pass `userId` explicitly.
- **Every chat turn runs through `@mera/agent-runtime`** (tools optional); "Chat mode / Agent mode" is a per-conversation flag. Preset tasks (title/translation/summary) call `@mera/model-runtime` directly, not through the runtime.
- Auth uses **Better Auth** (`@mera/auth`): the session is resolved in the tRPC context, the `userAuth` middleware only checks `ctx.userId`; services do not read session/token. Auth-specific procedures live in `api/trpc/auth`.
- Every `catch` logs with context and maps to `AppError`/`TRPCError`. Background jobs log, do not rethrow.
- Cursor-based pagination (`limit`, `cursor`) for messages/documents; no unbounded lists.
- SQL via Drizzle, parameterized queries only; transactions for writes across multiple tables.
- Wire contracts in `@mera/types` are the single source for response shapes; no leaking DB rows.

## tRPC

- `initTRPC` is called **once** in `@mera/trpc`; transformer `superjson`.
- Context: `{ db, user, services }`. Public procedures use `publicProcedure`, procedures requiring login use `authedProcedure` (with `userAuth` attached).
- Errors via `TRPCError` with standard `code`; the error formatter attaches `errorData` when the cause has `data`.
- Routers in `apps/server/src/api/trpc/<cap>/`, merged into the root router. Mounted at `/trpc` via `@hono/trpc-server`.
- Client in `@mera/trpc/client`, used with React Query in `apps/web`.

## Public REST API (`/api/v1`)

- Hono app in `@mera/openapi`; OpenAPI 3.1 spec built from zod (`z.toJSONSchema`) in `src/spec.ts`; Scalar UI via CDN. Changing the spec requires regenerating the SDK (once it exists).
- Success envelope: `{ success: true, data, message?, timestamp }`. DELETE returns `{ deleted, id }`.
- Error: `{ success: false, code, message, details?, requestId }`; branch on `code`, not `message`.
- Version in the path `/api/v1`; within a major version only backward-compatible changes. Error codes are only added, never renamed.
- Auth via API key `X-API-Key` + scope; `Idempotency-Key` for POSTs that aren't safe to repeat.

## Frontend

- Organized by **module**: `src/modules/<cap>/` (user | chat | knowledge | agent — names match backend capabilities), each module has `components/ hooks/ api/ store/` and **exports only through `index.ts`**. No `features/`.
- Vite + React + Tailwind + shadcn/ui. Primitives only in `components/ui/`; do not rewrite them yourself.
- Theme via CSS variables/design tokens; no raw hex in components.
- Call the server via the tRPC client + React Query; one hook per query/mutation, invalidate on mutate. (Lobehub uses SWR; Mera chose React Query because tRPC supports it first-class — documented in `REPO-RULES`.)
- Transport (trpc client, auth-client, base URL, error normalization) in `src/libs/`; modules call via `modules/<cap>/api/`. No UI state in transport.
- SSE in `src/libs/`, exposed via a hook.
- Props are explicit interfaces; no `React.FC`.
- Forms: React Hook Form + zod resolver.
- i18n: not yet; keep copy in module components, leave the hook boundary for later (Lobehub uses `react-i18next`).

## Tests

- Placed in a **`__tests__/`** directory next to the code: `services/chat/__tests__/create.test.ts`. No scattered `*.test.ts`; migrate old `.spec.ts` gradually.
- Backend: Vitest + Supertest against a real test Postgres; only mock external HTTP.
- Frontend: Vitest + Testing Library; cover loading/success/error.
- E2E: Playwright for login, chat, document upload.
- Bug fixes start with a test that reproduces the bug.

## Git & review

- One concern per commit. Format-only commits kept separate from logic commits.
- Don't mix renames with behavior changes.
- Forward-only migrations, committed alongside the code that needs them.

## Deviations from Lobehub

| Topic | Lobehub | Mera | Reason |
|---|---|---|---|
| Framework | Next.js (RSC + App Router) | Vite SPA + Hono | no Next; tRPC + React Query instead of RSC |
| Backend HTTP | Next route handlers (`src/app/(backend)`) | Hono app `apps/server` | one HTTP shell for all 3 surfaces |
| Router naming | `routers/` + `router-hono/` | `api/{trpc,webapi,rest}` | the name tells you which transport |
| Frontend layout | `src/features/` | `src/modules/<cap>` | module names match backend capabilities |
| Data fetching | SWR | React Query | first-class tRPC integration |
| AI runtime | in-process TS | TS built in-house following Lobehub's reference architecture (no code copied) | same language, no separate service |
| Package granularity | hundreds of feature packages | capabilities + technical packages | fewer packages, boundaries by capability |
