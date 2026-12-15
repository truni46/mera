# Repo Rules (learned from Lobehub, scope: fullstack)

> Source: [lobehub/lobehub](https://github.com/lobehub/lobehub) @ branch `canary` (surveyed 2026-12-08).
> Evidence is real paths in the source repo + their `docs/development/*` docs.
> Target: Vite/React 18 + Hono + PostgreSQL/Drizzle (see `docs/architecture.md`).
> These rules replace the earlier LibreChat-based set.
>
> Note: no data mining has been run yet (file counts, `any` ratio, etc.) like the previous set; the numbers below are
> quotas verified directly. Detailed metrics are left for a later mining pass.

## P0 — Required

- **[R1] [P0] No `any`; explicit types; reuse shared types instead of redefining them.**
  - Applies to: all TS in `apps/`, `packages/`.
  - Evidence: `tsconfig.json` `strict: true`; `docs/development/basic/feature-development.mdx` step 2 (define data models in `packages/types`).
  - How:
    ```ts
    // before
    function load(id: any) {
      return db.query(id);
    }
    // after
    function load(id: string): Promise<Conversation | null> {
      return db.query(id);
    }
    ```

- **[R2] [P0] Tests live in `__tests__/` next to code, filename `*.test.ts`.**
  - Not applied to: e2e flows (keep them in `e2e/`).
  - Evidence: `apps/server/src/routers/lambda/__tests__/`, `packages/trpc/src/lambda/middleware/__tests__/`, `packages/trpc/src/middleware/databaseError.test.ts`.
  - Changed from old set: loose `.spec.ts` → `__tests__/*.test.ts`.

- **[R3] [P0] Call `initTRPC` only once; use the superjson transformer and standard context.**
  - Evidence: `packages/trpc/src/lambda/init.ts` (`initTRPC.context<LambdaContext>().create({ transformer: superjson })`), `packages/trpc/src/lambda/context.ts`.
  - Applied to: `@mera/trpc`; capability routers only `import { router, protectedProcedure } from '@mera/trpc'`.

- **[R4] [P0] Public REST has an envelope + stable error codes + version in path.**
  - Evidence: `docs/development/api/conventions.mdx` (envelope `{ success, data, … }`, error `{ code, message, details, requestId }`), `docs/development/api/versioning.mdx` (`/api/v1`, error codes only added, never renamed).

## P1 — Should follow

- **[R5] [P1] Backend layering: router → service → module → repository → model.**
  - Router only validates + authorizes + calls service; service never touches `req/res`.
  - Evidence: `docs/development/basic/feature-development.mdx` (7-layer table), `apps/server/src/routers/`, `apps/server/src/services/`, `apps/server/src/modules/`.

- **[R6] [P1] One shared source of contracts/types (`@mera/types`), zod at boundaries.**
  - Domain models are independent; do not use Drizzle `$infer` as public types.
  - Evidence: `tsconfig.json` alias `@/types/*` → `packages/types/src/*`; `feature-development.mdx` step 2.

- **[R7] [P1] Separate data layer: model (single-table CRUD) and repository (complex queries) are different.**
  - Evidence: `packages/database/src/models/`, `packages/database/src/repositories/`.
  - Mera: follows Lobehub — models/repositories live in `packages/db`; a capability is only a directory-name convention.

- **[R8] [P1] Every `catch` logs with context and maps to a typed error.**
  - Evidence: `packages/trpc/src/middleware/{databaseError,upstreamError,userAuth}.ts`.
  - How: `@mera/trpc` middleware + `AppError` in `@mera/config`.

- **[R15] [P1] Auth is cross-cutting infrastructure, not a capability.**
  - One provider (**Better Auth**); context resolves session/API key → `ctx.user`; `userAuth` middleware only checks `ctx.userId` then `throw TRPCError({code:'UNAUTHORIZED'})`.
  - `user` is its own domain (`services/user/` + `routers/user/`), separate from auth.
  - Evidence: `src/auth.ts` + `src/libs/better-auth/define-config.ts` (`drizzleAdapter` + plugin), `src/app/(backend)/api/auth/[...all]/`, `packages/trpc/src/middleware/userAuth.ts`, `apps/server/src/routers/lambda/auth.ts`.

- **[R17] [P1] Middleware separate from handlers.**
  - HTTP middleware: `apps/server/src/api/middleware/` (Hono) — requestId/cors/error/rate-limit/session.
  - tRPC middleware: `@mera/trpc`; REST middleware: `@mera/openapi/src/middleware/`.
  - Handlers (route/procedure/controller) do not cram middleware logic.
  - Evidence: `packages/trpc/src/middleware/*`, `packages/trpc/src/lambda/middleware/*`, `packages/openapi/src/middleware/`, `apps/server/src/router-hono/middlewares/`.

## P2 — Optional

- **[R9] [P2] pnpm monorepo namespace `@mera/*`; path aliases point into `packages/*`.**
  - Evidence: `pnpm-workspace.yaml`, `tsconfig.json` `paths` (`@/database/*`, `@/types/*`, `@/libs/trpc/*`, `@/server/*`).

- **[R10] [P2] Feature directory + small single-responsibility files; split when a second responsibility appears.**
  - Evidence: `apps/server/src/services/<domain>/`, `apps/server/src/routers/lambda/` many small files with tests.
  - Not applied: a module with only one operation — do not create empty files.

- **[R11] [P2] Shortest possible file names (ideally one word); directories carry context; `import type` is its own statement.**
  - Avoid redundant suffixes (`Service`/`Repository`/`Handler`) in file names. Keep the LibreChat practice; matches Lobehub.
  - Evidence: `packages/trpc/src/lambda/{init,context}.ts`; alias `@/database/*`; `feature-development.mdx` service/`src/services/agent.ts`.

- **[R12] [P2] Client logic in the module (`src/modules/<cap>/api/`) calls the tRPC client; state via store (zustand slice).**
  - Evidence: `src/services/*.ts` (`AgentService.updateAgentConfig` calls `lambdaClient.agent.updateAgentConfig.mutate`), `src/store/`.
  - Mera: uses React Query with the tRPC client (Lobehub uses SWR — deviation recorded in `docs/conventions.md`).

- **[R13] [P3] Code should express itself; JSDoc only for non-obvious logic/public APIs; no comments that restate code.**
  - Evidence: `packages/trpc/src/lambda/init.ts` (public JSDoc), `conversations/save.ts` JSDoc on the exported contract.

- **[R14] [P2] Display text goes through an i18n hook (react-i18next).**
  - Mera status: **deferred** — no i18n yet; leave a hook boundary and do not hardcode in shared primitives.

- **[R16] [P2] Routers are placed by transport; frontend is placed by module.**
  - Backend: `apps/server/src/api/{trpc,webapi,rest}` — the name immediately says tRPC / webapi / public REST.
  - Frontend: `apps/web/src/modules/<cap>` (user|chat|knowledge|agent|memory), matching backend capabilities; no `features/`.
  - This is an intentional deviation from Lobehub's `routers/` + `router-hono/` + `src/features/` (recorded in `docs/architecture.md` §14).

## Do NOT copy

- Next.js App Router / RSC / `src/app/(backend)` — Mera does not use Next.
- Splitting packages per feature (hundreds of packages) — Mera groups by capability.
- MongoDB-specific / tenant isolation — Mera uses PostgreSQL.

## Reference architecture (learn, do not copy code)

Lobehub is an **architecture reference**, not a package source. Mera learns how they organize things (layout, layers, tRPC context, LLM adapters, agent runtime) and then **writes its own code**; no vendoring/copying code. Reason: `LICENSE` is the _LobeHub Community License_ (Apache 2.0 + conditions) — developing/distributing derivative work from their code requires a commercial license. The list of patterns to learn is in `docs/architecture.md` §16.

## Remaining mining work (when going deeper)

- Measure metrics like the previous set (file counts, `any` ratio, number of tests) to get quantitative evidence.
- Read `docs/development/basic/contributing-guidelines.mdx`, `oxlint.config.mts`, `prettier.config.mjs`, `stylelint.config.mjs` to settle lint/format/import-order rules.
- Read `packages/openapi/src/*` to settle the public REST implementation details.
