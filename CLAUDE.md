# CLAUDE.md

## Project Overview

Mera — an open-source agent platform where users own a personal team of AI agents: conversational chat with agents, RAG over documents, and a roadmap toward data warehouse/lake connections.

- **pnpm monorepo** (modular monolith): `apps/web` (Vite + React + TS + Tailwind v4 + shadcn), `apps/server` (Hono host + TS), `packages/*` (`@mera/*`).
- **AI runs in TypeScript** — the Python backend is gone.
- **DB**: PostgreSQL + Drizzle ORM; pgvector for RAG.
- **HTTP**: one Hono host — `/trpc` (internal tRPC), `/webapi` (SSE/file/health), `/api/v1` (Public REST), `/api/auth/*` (Better Auth).

> Documentation is the source of truth; update it before changing code:
>
> - `docs/architecture.md` — architecture and roadmap.
> - `docs/conventions.md` — conventions (layout, naming, modules, API, tests).
> - `docs/data-model.md` — schema.
> - `REPO-RULES.md` — rules with supporting evidence.

---

## Behavioral Guidelines

Bias toward caution over speed; use judgment for small tasks.

### 1. Think Before Coding

- Do not assume. State assumptions explicitly; ask when unsure.
- Multiple interpretations → present them, do not pick silently.
- There is a simpler way → say so; push back when needed.
- Unclear → stop and point out what is ambiguous.

### 2. Simplicity First

- The least code that solves the task. Do not abstract something used once.
- Do not add features beyond the request, no "config for the future".
- Do not handle errors for impossible situations.
- If 200 lines can become 50 → rewrite.

### 3. Surgical Changes

- Touch only what needs touching; clean up only what you created.
- Do not "improve" surrounding code/commands/formatting; do not refactor what is not broken.
- Follow existing style. Spot dead code → mention it, **do not delete it yourself**.
- Every changed line must trace to the request.

### 4. Goal-Driven Execution

- Define success criteria, then iterate until they are met.
- "Fix bug" → write a reproduction test, then make it pass. "Refactor" → green tests before and after.
- Multi-step task → give a short plan with verification steps.

### 5. Never Read or Expose Secrets

- **Never read or print sensitive values**: `.env`, `.env.local`, `.env.production`, R2/DB/LLM/OCR credentials, tokens, secrets, JWTs, passwords, API keys.
- When debugging env, read only **variable names + whether they have a value** (e.g. `!!process.env.R2_ACCESS_KEY_ID`), never print values.
- Never commit secrets; never put sensitive values in commit messages, comments, or output.

### 6. Commits Need Approval

- **Do not commit on your own.** Only _suggest_ a commit: summarize the change + propose a conventional message, then **wait for user approval** before running `git commit`.
- Commit only the parts the user approved; do not bundle out-of-scope changes.

---

## Naming

- Functions/variables/methods: **camelCase** (`getCurrentUser`, `loadConversations`).
- Classes/types/components: **PascalCase** (`AuthService`, `ChatMessage`).
- Files: **short names** (directories carry context) — `chat/create.ts`. React components: PascalCase. Model files: singular camelCase (`conversation.ts`).
- DB columns: **camelCase in double quotes** (`"userId"`, `"createdAt"`) — no snake_case.
- Packages: `@mera/<name>` lowercase.

## Architecture Patterns

### Monorepo layout

```
apps/web/       # Vite React SPA: src/modules/<cap>, components/, libs/, routes/
apps/server/    # Hono host: api/{middleware,trpc,webapi,rest}, services/, modules/
packages/       # @mera/{types,const,utils,db,config,auth,trpc,model-catalog,model-runtime,observability,context,file,rag,prompts,agent-runtime,openapi}
```

One-way dependency: `apps/*` → `packages/*`. Packages **never** import `apps/*`.

### Capability = directory convention

A capability is **not** a package. It is a matching pair of directories:

```
apps/server/src/api/trpc/<cap>/index.ts   # thin router: validate + authorize + call service
apps/server/src/services/<cap>/index.ts   # business logic + DB access (never touches req/res)
packages/db/src/schemas/                  # tables for every capability
```

Another capability that needs data → call a public function in `services/<cap>/index.ts`, **never** import its repository/model directly.

### Data layer (`@mera/db`)

- `schemas/` — pgTable (Drizzle), camelCase quoted; zod generated with `drizzle-zod`.
- `models/` — single-table CRUD. `repositories/` — complex, cross-table queries.
- Never leak DB rows the wire: map to types in `@mera/types`.

### AI boundaries

- `@mera/model-runtime` — provider adapters, streaming, tokens, structured output, model listing. No DB, no tools.
- `@mera/model-catalog` — static provider/model cards. No SDK dependency.
- `@mera/observability` — metadata-only OTel instrumentation and sanitized log bridge; never captures content.
- `@mera/context` — builds context. `@mera/agent-runtime` — agent loop.
- Every chat turn goes through `@mera/agent-runtime`; preset tasks (title/translation/summary) call `@mera/model-runtime` directly.

---

## Error Handling

- Every `try/catch` must log before rethrowing — no empty `except: raise`.
- Use `AppError`/`TRPCError` with standard `code`; router/service maps errors with context (id, function, operation).
- Background jobs (`setTimeout`/queue) log errors, **do not** rethrow.
- No empty `catch`; at minimum `catch (e)` then log.

## Comments

- **Write comments in English** (code, config, SQL — all of it).
- Only comment when code can't explain itself; prefer docstrings for functions/classes.
- No decorative separator lines (`// ----`, `// ====`, `// ****`).
- One line, `// <content>`.

## Frontend Conventions

- **Services** class-singleton (`export default new APIService()`).
- State: React Context for auth; layout-level state via `useOutletContext()`.
- Routing: React Router, `ChatLayout` wraps authenticated routes.
- Features by **module** `src/modules/<cap>` (user|chat|knowledge|agent|memory), no `features/`; transport in `src/libs/`.
- `components/ui/` contains shadcn primitives only (lowercase, generated). Feature components in `src/modules/<cap>/components/`. Import: `import { Button } from "@/components/ui/button"`.
- Responsive font size: `html { font-size: clamp(13px, 1.061vw, 16px); }`.

## Environment

- Use **pnpm** (via `corepack`), workspace `apps/*` + `packages/*`. No `npm install` (no `package-lock.json` anymore).
- **Frontend** dev server: port **5173**. **Server** (Hono): port **3001** (`BACKEND_PORT`). Both read the shared `.env`.
- Port 5173 occupied → **ask the user** to kill the old process; do not change the port on your own.

## Tests

- Put tests in `__tests__/` next to the code, filename `*.test.ts` (do not scatter `*.test.ts` files).
- Backend: Vitest + Supertest with real Postgres; mock external HTTP only.
- Every bug fix starts with a test that reproduces the bug.
