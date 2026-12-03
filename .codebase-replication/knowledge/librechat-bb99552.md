# LibreChat knowledge pack (human-readable twin)

Machine-readable source: `librechat-bb99552.json`.

- Source: https://github.com/LibreChat-AI/LibreChat @ `bb99552` (2026-12-03)
- Scope: fullstack · TypeScript/JavaScript · Express + React + MongoDB
- Sampled: `packages/api/src`, `packages/data-schemas/src/models`, `packages/data-provider/src`, `client/src/data-provider`, `api/server`
- Target: module-based TypeScript backend on PostgreSQL, React 18 + Vite + shadcn/ui

## Numbers that justify the rules

| Signal | Value |
|---|---|
| TS files sampled | 2,818 |
| `any` usages | 30 (~1%) |
| `import type` lines | 4,552 |
| Single-word file names (api TS) | 1,105 / 1,277 (86.5%) |
| Co-located `*.spec.ts` | 1,067 |
| `logger.error/warn` calls (packages/api) | 2,209 |
| `useLocalize()` usages | 706 |
| Feature `queries.ts` files | 21 |
| Model files (singular camelCase) | 69 |

## Rules

| ID | Precedence | Rule |
|---|---|---|
| R1 | P1 | No `any`; explicit param/return types; reuse shared types |
| R2 | P0 | Tests co-located as `*.spec.ts` |
| R2b | P2 | Standalone `import type`; 3-section import order |
| R3 | P2 | Single-word file names, directory gives context |
| R4 | P2 | Feature dir + one small module per operation |
| R5 | P1 | One model per entity, singular camelCase; data access takes deps |
| R6 | P1 | One shared contract layer (endpoints/types/zod/data-service) |
| R7 | P2 | Frontend React Query hooks per feature under `data-provider/` |
| R8 | P1 | routes → controller → service → model; no req/res in services |
| R9 | P1 | Catch, log with context, map status; stateless JWT |
| R10 | P0 | Tests beside code, loading/success/error |
| R11 | P3 | Self-documenting code; JSDoc only when needed |
| R12 | P2 | User-facing text via one localization hook (deferred here) |

## Documented conflicts

1. `conventions.mdx` describes the legacy `/api` (PascalCase `*Controller`/`*Service`); modern `packages/api` uses single-word functional modules. New code follows the modern shape.
2. Model files: doc says PascalCase, code uses singular camelCase. Code wins.
3. Jest in docs; target uses Vitest (Vite-native).
4. MongoDB/Mongoose in source; target keeps PostgreSQL — shape transfers, ODM does not.

See `REPO-RULES.md` at the repo root for the applied version and `docs/conventions.md` for the project standard.
