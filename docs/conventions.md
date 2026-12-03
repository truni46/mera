# Mera Conventions

Adopted 2026-12-03. Based on the [LibreChat conventions](https://github.com/LibreChat-AI/docs/blob/main/content/docs/development/conventions.mdx) (`bb99552`), adapted to this repo's module-based backend, PostgreSQL and shadcn/ui.
Evidence and rule IDs live in `REPO-RULES.md`; the mined source pack is in `.codebase-replication/knowledge/librechat-bb99552.json`.

When this document and an older note conflict, this document wins.

## Layout

```
shared/                      # wire contracts: endpoints, types, zod schemas, data service
  endpoints.ts
  types/
  schemas/

src/                         # React client
  components/ui/             # shadcn primitives only (generated, do not hand-roll)
  components/<feature>/      # feature components
  data-provider/<Feature>/   # queries.ts + index.ts (React Query hooks)
  hooks/
  pages/
  services/                  # transport only: fetch wrapper, SSE, WebSocket
  lib/                       # cn(), formatting, small pure helpers

backend/                     # TypeScript backend (module-based)
  src/
    main.ts                  # bootstrap only
    config/                  # env, db, logger, redis
    common/                  # middleware, errors, deps, pagination
    proxy/                   # pass-through to the Python service; shrinks each phase
    modules/<name>/
      routes.ts              # HTTP methods + middleware + controller binding
      controller.ts          # request/response mapping; no business logic
      service.ts             # business logic; never touches req/res
      model.ts               # Drizzle table + entity type
      repository.ts          # queries for this module
      types.ts               # module-internal types (wire types go to shared/)
    integrations/
      ai/                    # HTTP client for the Python AI service
  drizzle/                   # SQL migrations

integrations/ai/             # Python FastAPI: RAG, agents, OCR, memory (separate runtime)
server/                      # legacy Python entrypoint, removed after cutover
```

Rules: `src/` never imports from `backend/`; both import from `shared/`. Core modules never import Python code — only `integrations/ai` does, over HTTP.

## Naming

- Functions, variables, methods: **camelCase**. Classes, types, components: **PascalCase**.
- Files: **single word** where possible; the directory carries the context (`conversations/save.ts`, `auth/service.ts`). React component files are PascalCase (`ChatMessage.tsx`).
- Model files: singular camelCase (`conversation.ts`, `accessRole.ts`).
- Database: keep the existing camelCase quoted identifiers (`"userId"`, `"createdAt"`); never introduce snake_case columns.
- Localization keys, when they land: semantic prefixes (`com_ui_`, `com_chat_`).

## Code structure

- **Never-nesting**: early returns, flat code, small named helpers.
- **Functional first**: pure functions and immutable data; `map`/`filter`/`reduce` over imperative loops. Reach for a class only when state encapsulation genuinely helps (providers, connections).
- **One responsibility per module.** `service.ts` starts as the module's business logic; when it grows a second responsibility, split it into operation files (`save.ts`, `rename.ts`) and keep `service.ts` as the facade.
- **No dynamic imports** unless a cold path requires it.
- **No duplicated logic**: extract to `lib/`, `common/`, or `shared/` — parameterized, not copy-pasted.

## TypeScript

- `strict: true`. No `any`. Avoid `unknown`, `Record<string, unknown>` and `as unknown as T` — they usually mean a missing type.
- Explicit types on exported functions; infer locals.
- Check `shared/` before defining a DTO. One shape per concept.
- Use `zod` for anything crossing the boundary (request bodies, env, integration responses); infer TS types from the schema.
- `import type` must be its own statement — never `import { Foo, type Bar }`.
- Import order: package imports (shortest line first), `import type` (longest first), local imports (longest first).

## Backend

- REST + `/api/v1` prefix. Status codes: 2xx success, 4xx client, 5xx server.
- Routes stay thin; controllers translate HTTP; services own logic; repositories own SQL.
- Services never receive `req`/`res`. If a service needs the caller, pass `userId` explicitly.
- JWT auth is stateless, via `requireAuth` middleware. Never read the token in a service.
- Every `catch` logs with context and maps to a typed error (`AppError`). Background jobs log and do not rethrow.
- Validate input at the controller boundary with a shared zod schema; return the parsed value.
- Pagination: cursor-based for messages/documents; never unbounded lists.
- SQL via Drizzle; parameterized queries only. Transactions for multi-table writes.
- Wire contracts (`shared/`) are the only source of response shapes; do not leak DB rows.

## Frontend

- **shadcn/ui is the component base.** Add primitives with the CLI into `src/components/ui/`; do not fork or restyle them. Compose features from primitives.
- Theme through CSS variables / design tokens (`@theme` after the Tailwind v4 migration). No raw hex values in components.
- **React Query** for all HTTP reads/writes: one `queries.ts` per feature under `src/data-provider/<Feature>/`, re-exported by `index.ts`. Invalidate on mutation.
- `services/` only does transport: base URL, auth header, error normalization. No UI state, no business rules.
- Streaming (SSE/WebSocket) stays in `services/`; expose it through a hook.
- Keep render logic minimal; extract hooks and subcomponents.
- Props are typed interfaces; no `React.FC`.
- Form state: React Hook Form + zod resolver.
- All user-facing copy will go through `useLocalize()` once i18n lands. Until then, keep copy in feature components, not shared primitives.

## Tests

- Co-located `*.spec.ts` beside the module.
- Backend: Vitest + Supertest against a real Postgres test database (`TEST_DATABASE_URL`); mock only external HTTP.
- Frontend: Vitest + Testing Library; cover loading, success and error states.
- E2E: Playwright for login, chat, document upload.
- A bug fix starts with a failing spec.

## Git and review

- One concern per commit. Format-only commits are separate from logic changes.
- Do not mix a rename with a behaviour change.
- Migrations are forward-only and committed with the code that needs them.

## Deviations from LibreChat

| Topic | LibreChat | Mera | Why |
|---|---|---|---|
| Backend layout | npm workspaces (`/api` + `/packages/*`) | module-based `backend/src/modules/*` | explicit product decision; keeps one deployable |
| Backend directory | `api/` | `backend/` | reads clearly beside `src/` (client) and does not collide with the `server/` Python service |
| Database | MongoDB + Mongoose | PostgreSQL + Drizzle | existing schema and data; no migration risk |
| AI/RAG | in-process | separate Python service behind `integrations/ai` | keeps LangGraph/LightRAG/OCR where they work |
| Test runner | Jest | Vitest | native to Vite; one transform pipeline |
| i18n | `useLocalize()` everywhere | deferred, boundary reserved | no i18n layer yet; avoid a half migration |
| Lint | ESLint flat config | deferred (TS 7 vs `@typescript-eslint` peer range) | toolchain gap, tracked in REPO-RULES |

## Migration order

1. Conventions + tooling (this document, Prettier, tsconfig alias).
2. `shared/` contracts extracted from `src/types` and the Python schemas.
3. Tailwind v4 + shadcn foundation; migrate primitives, then chat.
4. `backend/` skeleton; move auth → conversations/messages → folders/documents → settings/quota.
5. Python reduced to `integrations/ai` (RAG/agents/OCR/memory) behind internal HTTP.
6. Tests and CI at each step; no step lands without a green typecheck.
