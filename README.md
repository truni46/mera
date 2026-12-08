# Mera

Ứng dụng AI Tutor: chat hội thoại với agent + quản lý tri thức (RAG) trên tài liệu người dùng.

## Kiến trúc

Monorepo pnpm (modular monolith):

```
apps/web       @mera/web      — Vite + React + Tailwind + shadcn
apps/server    @mera/server   — Hono host (tRPC / webapi / REST) + services
packages/*     @mera/<name>   — types, const, utils, db, config, auth, trpc, ai, context, file, prompts, agent-runtime, openapi
```

- **DB**: PostgreSQL (Drizzle ORM). **AI chạy trong TypeScript** — không có backend Python.
- **Host HTTP**: Hono (một app cho `/trpc`, `/webapi`, `/api/v1`, `/api/auth/*`).
- Tài liệu: kiến trúc `docs/architecture.md`, quy ước `docs/conventions.md`, data model `docs/data-model.md`, rule kèm bằng chứng `REPO-RULES.md`.

## Yêu cầu

- Node.js 24+
- pnpm (qua `corepack`)
- PostgreSQL 15+

## Cài đặt

```bash
corepack enable pnpm
pnpm install
cp .env.example .env   # rồi điền DB/secret
```

## Chạy dev

```bash
pnpm dev:server   # API ở http://localhost:3001
pnpm dev          # web ở http://localhost:5173 (proxy /api/v1 → 3001)
```

## Scripts (root)

| Lệnh | Việc |
|---|---|
| `pnpm dev` / `pnpm dev:server` | chạy web / server |
| `pnpm build` | build mọi package (`-r`) |
| `pnpm typecheck` / `pnpm test` | typecheck / test toàn workspace |
| `pnpm format` / `pnpm format:check` | prettier |

## Docker

```bash
docker compose up -d --build
```

Dựng `web` (nginx, port 80), `server` (port 3001), và `db` (Postgres).

## Tính năng

- **Memory dài hạn/ngắn hạn**: giữ ngữ cảnh người dùng theo thời gian.
- **Agents**: planner / research / implement / report.
- **Số hóa tài liệu**: chuyển ảnh và nhiều định dạng file thành tài liệu để Q&A.
- **Trích dẫn nguồn**: câu trả lời kèm trích dẫn trang/mục của tài liệu.

## Giao diện

<p align="center">
  <img src="docs/feature1.png" width="900"/>
</p>

<p align="center">
  <img src="docs/feature2.png" width="900"/>
</p>

<p align="center">
  <img src="docs/feature3.png" width="900"/>
</p>
