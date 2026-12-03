# Repo Rules (learned from LibreChat, scope: fullstack)

> Source: https://github.com/LibreChat-AI/LibreChat @ `bb99552` (2026-12-03).
> Pack: `.codebase-replication/knowledge/librechat-bb99552.json`.
> Sampled: `packages/api/src`, `packages/data-schemas/src/models`, `packages/data-provider/src`, `client/src/data-provider`, `api/server`.
> Source stack: TypeScript/Express/React/MongoDB. Target: TypeScript/Node 24/React 18/Vite/PostgreSQL.
> Adapted for a module-based backend — see `docs/conventions.md` for the project-specific layout.

## P0 Must-follow (tooling-enforced / project-wide)

- **[R1] [P1] Never `any`; type every parameter and return value.**
  Context: all TS in `src/`, `backend/`, `shared/`. NOT at an untyped third-party boundary — write a typed adapter.
  Evidence: 30 `any` usages in 2,818 TS files (~1%), 4,552 `import type` lines. `packages/api/src/conversations/load.ts:6-10`.
  Apply as:
  ```ts
  // before
  function load(id: any) { return db.query(id); }
  // after
  function load(id: string): Promise<Conversation | null> { return db.query(id); }
  ```

- **[R2] [P0] Tests live beside the code as `*.spec.ts`.**
  Context: every new module. NOT for end-to-end flows (those go to `e2e/`).
  Evidence: 1,067 spec files; e.g. `packages/api/src/conversations/save.spec.ts`.
  Apply as: `backend/src/modules/conversations/service.spec.ts` next to `service.ts`.

- **[R8] [P1] Layer backend modules: routes → controller → service → model.**
  Context: every `backend/src/modules/<name>/`. NOT for a route that only forwards a call — it may call the service directly.
  Evidence: `api/server/routes/auth.js:1-30` imports controllers only; `UserController.js` delegates to services.
  Apply as:
  ```ts
  // routes.ts
  router.post('/', requireJwtAuth, controller.create);
  // controller.ts — request/response only
  // service.ts — business logic, no req/res
  ```

- **[R5] [P1] One model file per entity, singular camelCase, in `models/`; the repository takes its dependencies as arguments.**
  Context: database layer. NOT for ad-hoc reporting queries — keep them in the module repository with explicit return types.
  Evidence: 69 model files (`agent.ts`, `accessRole.ts`); `packages/data-schemas/src/models/agent.ts:1-9`.
  Apply as:
  ```ts
  // backend/src/modules/conversations/model.ts
  export const conversations = pgTable('conversations', { ... });
  export type Conversation = typeof conversations.$inferSelect;
  ```

- **[R6] [P1] One shared contract layer for endpoints, types, zod schemas and the data service.**
  Context: anything crossing the client/server boundary. NOT for server-internal types.
  Evidence: `packages/data-provider/src/{api-endpoints.ts,data-service.ts,keys.ts,types/}`, 138 zod imports.
  Apply as: `shared/endpoints.ts` + `shared/types/*` imported by both `src/` and `backend/`.

## P1/P2 Should-follow

- **[R3] [P2] Single-word file names; the directory supplies context.**
  Context: new backend/frontend modules. NOT for React components (PascalCase) or two-word domain nouns (`accessRole.ts`).
  Evidence: 1,105/1,277 api TS files are single-word (86.5%); `conversations/{load,save,rename,archive}.ts`.
  Apply as: `auth/service.ts` instead of `authService.ts`.

- **[R4] [P2] Feature directory + one small module per operation; split a service when it takes on a second responsibility.**
  Context: `backend/src/modules/*`. NOT where a module genuinely has one operation.
  Evidence: `packages/api/src/conversations/` holds 17 operation files, each with a spec.
  Apply as: `conversations/save.ts`, `conversations/rename.ts` instead of one 800-line service.

- **[R2b] [P2] Standalone `import type`; 3-section import order (packages shortest→longest, types longest→shortest, local longest→shortest).**
  Context: all TS/TSX. NOT inline `type` modifiers inside value imports.
  Evidence: `conversations/load.ts:1-8`, `data-provider/src/api-endpoints.ts:1-6`, 4,552 `import type` lines.
  Apply as:
  ```ts
  import { Foo } from './baz';
  import type { Bar } from './baz';
  ```

- **[R7] [P2] Frontend data hooks per feature: `data-provider/<Feature>/queries.ts`, re-exported by `index.ts`; React Query for API calls.**
  Context: HTTP data fetching. NOT for SSE/WebSocket streaming — keep transport in `services/`, expose a hook.
  Evidence: 21 `queries.ts` files under `client/src/data-provider/`.
  Apply as: `src/data-provider/Conversations/queries.ts` exports `useConversations()`.

- **[R9] [P1] Catch, log with context, map to a status; never silently swallow. JWT auth is stateless middleware.**
  Context: every handler and background job. NOT when a global error middleware logs at the boundary — log once.
  Evidence: 2,209 `logger.error|warn` calls in `packages/api/src`; `requireJwtAuth` in `api/server/routes/auth.js`.
  Apply as:
  ```ts
  catch (e) {
    logger.error(`saveConversation failed: ${id}`, e);
    throw new AppError(500, 'save failed');
  }
  ```

- **[R12] [P2] User-facing text goes through one localization hook.**
  Context: client components. NOT developer-only strings.
  Evidence: 706 `useLocalize()` usages.
  Status for this repo: **deferred** until the UI migration adds i18n; new components must not hardcode copy in shared primitives.

- **[R11] [P3] Self-documenting code; JSDoc only for non-obvious logic/public APIs; no narration comments.**
  Context: all code. NOT for a real invariant or an external quirk that needs explanation.

## File management + dependency rules

- Modules: `backend/src/modules/<name>/{routes,controller,service,model,types}.ts`; split services by operation when they grow (R4).
- Allowed: `routes → controller → service → model`; `service → shared/`; `controller → shared/`.
- Allowed: `src/ → shared/`, `src/ → services/` (transport only).
- Forbidden: `service → routes/controller`; `model → service`; `src/ → backend/`; core modules → Python integration code.
- Allowed integration edge: `backend/src/integrations/ai/*` (HTTP client) ← called by `service.ts` only.
- One contract source: `shared/` owns wire types; never redefine a DTO inside a module.

## Tooling

- Formatter: Prettier, `printWidth 100`, 2 spaces, single quotes, trailing commas, `endOfLine: auto`.
- Types: `strict: true`; no `any` (R1). TypeScript 7 `tsc --noEmit` is the gate.
- Lint: deferred — `@typescript-eslint` currently peers `typescript <6.1` and the repo is on 7.0.2. Revisit before the TS backend lands, or use oxlint meanwhile.
- Tests: Vitest + Supertest for API modules, Playwright for e2e (LibreChat uses Jest; documented deviation).
- Builds: `npm run build` at root; typecheck `npm run typecheck`.

## Do NOT copy

- Mongoose schemas, plugins, tenant isolation — MongoDB-specific; target stays PostgreSQL.
- The legacy `/api` JS wrapper pattern — target has no JS backend to preserve.
- `packages/*` monorepo split — target keeps a module-based backend by decision.
- Client i18n JSON pipeline — adopt the hook boundary first, keys later.
