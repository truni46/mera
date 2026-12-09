# API

> Trạng thái hiện tại: **chưa có Swagger/OpenAPI UI**. `@mera/openapi` còn rỗng
> (`packages/openapi/src/index.ts` = `export {};`); Phase 6 mới dựng
> `hono-openapi` + zod + Scalar. Tài liệu này là danh sách endpoint **thật**,
> đọc từ route file — cập nhật mỗi khi thêm/đổi route.

## Bề mặt

Một host Hono/Node (`apps/server`) phục vụ ba bề mặt, chia theo prefix
(`apps/server/src/host.ts`):

| Bề mặt | Prefix | Transport | Auth |
|---|---|---|---|
| Legacy Express | `/api/v1/*` | Express (chỉ còn `/health`) | Session cookie (`requireAuth`) |
| WebAPI | `/webapi/*` | Hono | Công khai / internal JWT cho `/async` |
| Public REST | `/api/v1/*` | Hono (`@mera/openapi`) | **chưa mount** (Phase 6) |
| tRPC | `/trpc/*` | Hono (`@hono/trpc-server` + `@mera/trpc`) | Session cookie → `ctx.user` |
| Better Auth | `/api/auth/*` | Hono | Hạ tầng xác thực |

URL cơ sở:

- **Dev**: web `http://localhost:5173`, server `http://localhost:3001`. Vite proxy
  `/api/v1` và `/trpc` → `3001`; frontend gọi đường dẫn tương đối (`/api/v1`, `/trpc`).
- **Prod**: nginx (cổng 80) proxy `/api/` → `server:3001`.

## `/api/v1` — Express legacy

Chỉ còn `/health` (kiểm tra DB). Mọi capability của Phase 5 đã chuyển sang
`/trpc` và `/webapi`; app Express giữ lại tạm để phục vụ `host.ts` cho tới khi
gỡ hẳn.

| Method | Path | File |
|---|---|---|
| GET | `/api/v1/health` | `app.ts` (kiểm tra DB) |

## `/webapi` — Hono

| Method | Path | Auth | File |
|---|---|---|---|
| GET | `/webapi/health` | công khai | `api/webapi/index.ts` |
| POST | `/webapi/chat/completions` | session cookie | `api/webapi/chat/index.ts` (SSE) |
| POST | `/webapi/knowledge/documents/upload` | session cookie | `api/webapi/knowledge/index.ts` (multipart) |
| GET | `/webapi/knowledge/documents/:documentId/file` | session cookie | `api/webapi/knowledge/index.ts` |
| GET | `/webapi/knowledge/documents/:documentId/ocr` | session cookie | `api/webapi/knowledge/index.ts` |
| POST | `/webapi/agents/:agentId/run` | session cookie | `api/webapi/agent/index.ts` |
| POST | `/webapi/agents/:agentId/stream` | session cookie | `api/webapi/agent/index.ts` (SSE) |
| POST | `/webapi/memory/chat` | session cookie | `api/webapi/memory/index.ts` (SSE) |
| POST | `/webapi/async/knowledge/chunk` | internal JWT | `api/webapi/async.ts` |
| POST | `/webapi/async/knowledge/embed` | internal JWT | `api/webapi/async.ts` |
| POST | `/webapi/async/memory/extract` | internal JWT | `api/webapi/async.ts` |

`/async` là router server-to-server cho pipeline knowledge (upload handler gọi
nội bộ qua `services/knowledge/trigger.ts`), bảo vệ bằng internal JWT ký từ
`JWKS_KEY`.

## `/trpc` — tRPC nội bộ

Mount trong `api/trpc/index.ts` (`@hono/trpc-server`). Context phân giải Better Auth
session → `ctx.user` (`api/trpc/context.ts`); router ở `api/trpc/<cap>/`, merge vào
`api/trpc/router.ts`. Transformer: superjson. Client: `@mera/trpc/client`
(`createClient<AppRouter>`) + React Query, transport ở `apps/web/src/lib/trpc.ts`.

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
| `agent.list` | query | session (`authedProcedure`) | `api/trpc/agent/index.ts` |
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

## `/api/auth/*` — Better Auth

Toàn bộ do `auth.handler` xử lý (`api/auth.ts`). Endpoint do Better Auth định
nghĩa, ví dụ: `POST /api/auth/sign-up/email`, `POST /api/auth/sign-in/email`,
`GET /api/auth/get-session`, `POST /api/auth/sign-out`.

## Chưa mount

- Public REST trên Hono (`packages/openapi`) → chờ Phase 6; hiện `/api/v1` vẫn do
  Express legacy sở hữu.

## Khoảng trống đã biết

- `GET /api/v1/quota/status` không tồn tại trên server → `404`. UI quota tạm ẩn;
  component `QuotaWidget` giữ lại cho sau, hook `useChatMessaging` không còn gọi.
