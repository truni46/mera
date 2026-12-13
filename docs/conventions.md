# Mera Conventions

> Cập nhật 2026-12-08. Thay thế bản dựa LibreChat trước đó.
> Dựa trên kiến trúc & tài liệu của [lobehub/lobehub](https://github.com/lobehub/lobehub) @ `canary`,
> điều chỉnh cho stack Vite + Hono + PostgreSQL của Mera.
> Kiến trúc tổng thể: `docs/architecture.md`. Rule kèm bằng chứng: `REPO-RULES.md`.

Khi tài liệu này xung đột với ghi chú cũ, tài liệu này thắng.

## Layout

Xem `docs/architecture.md` §4. Tóm tắt:

```
apps/web/         # Vite React SPA: src/modules/<cap>, components/, libs/, routes/
apps/server/      # Hono host: api/{trpc,webapi,rest}, services/, modules/
packages/         # @mera/* : types, const, utils, db, config, auth, trpc, ai, context, file, prompts, agent-runtime, openapi
```

Quy tắc phụ thuộc: `apps/*` → `packages/*`. Package **không** import `apps/*`. Capability không đọc repository/schema của nhau (chỉ qua `services/<cap>/index.ts`). Không có backend AI bằng Python — AI là TS (xem `docs/architecture.md` §11).

## Naming

- Hàm/biến/method: **camelCase**. Class/type/component: **PascalCase**.
- Package kỹ thuật: `@mera/<name>` (lowercase, một từ khi được). Capability domain **không** phải package — nó là cặp thư mục `api/trpc/<cap>` + `services/<cap>`.
- File: **tên ngắn nhất có thể** — lý tưởng là một từ; thư mục đã mang ngữ cảnh nên không nhét lại vào tên (`chat/create.ts`, không phải `chat/conversationCreateService.ts`). Tránh hậu tố thừa (`Service`, `Repository`, `Handler`) trong tên file. Component React: PascalCase (`ChatMessage.tsx`). (Đây là điểm giữ từ thực hành LibreChat, và khớp Lobehub: `packages/trpc/src/lambda/{init,context}.ts`.)
- Model file: camelCase số ít (`conversation.ts`).
- Cột DB: giữ camelCase trong nháy kép (`"userId"`, `"createdAt"`); không dùng snake_case.
- tRPC router: một file theo domain, export một object router (`agentRouter`).

## Cấu trúc module (capability = quy ước thư mục)

Một capability trải trên các thư mục chuẩn, **không phải một package riêng** (đúng cách Lobehub):

```
apps/server/src/
├── api/
│   ├── middleware/            # Hono middleware chung: requestId, cors, error, rate-limit, session
│   ├── trpc/<cap>/index.ts    # tRPC router + procedure handler  → /trpc
│   ├── webapi/<cap>/          # Hono route + handler (SSE/file)  → /webapi
│   └── rest/                  # mount Public REST v1 (spec ở @mera/openapi)  → /api/v1
├── services/<cap>/index.ts    # business logic + DB access (không đụng req/res)
├── modules/<name>/            # module không đụng DB (vd engine thuần)
└── utils/
# mọi thư mục trên đều có __tests__/ cạnh nó (không rải *.test.ts lẻ)

packages/db/src/
├── schemas/<entity>.ts        # pgTable (Drizzle), camelCase quoted
├── models/<entity>.ts         # CRUD một bảng
└── repositories/<name>.ts     # query phức tạp, cross-table
```

Package kỹ thuật (`@mera/types|const|utils|db|config|auth|trpc|ai|context|file|prompts|agent-runtime|openapi`) chỉ chứa thứ dùng chung; **domain logic nằm trong `apps/server/src/services`**.

- **Never-nesting**: early return, hàm nhỏ, nhánh phẳng.
- **Functional first**: hàm thuần + dữ liệu bất biến; `map/filter/reduce`. Chỉ dùng class khi thực sự cần đóng gói state (provider, connection).
- **Một trách nhiệm mỗi file**: tách service khi nó gánh trách nhiệm thứ hai; không tạo file rỗng cho một op một dòng.
- Không dynamic import trừ cold path.
- Không lặp logic: trích về `@mera/config`, `@mera/types` — tham số hoá, không copy.

## TypeScript

- `strict: true`. Không `any`. Hạn chế `unknown`/`Record<string, unknown>`/`as unknown as T` — thường là type thiếu.
- Type tường minh cho hàm export; type suy luận cho biến local.
- Check `@mera/types` trước khi định nghĩa DTO. Một shape mỗi khái niệm.
- Dùng `zod` cho mọi thứ qua biên giới (env, body, response tích hợp); suy type từ schema.
- `import type` là câu lệnh riêng — không `import { X, type Y }`.
- Path alias `@mera/*` trỏ vào `packages/*` (xem tsconfig root); không import xuyên package bằng đường dẫn tương đối dài.

## Backend

- **Router mỏng**: validate input bằng zod, kiểm tra quyền, gọi service. Không logic nghiệp vụ trong router.
- Middleware tách khỏi handler: HTTP middleware ở `api/middleware/` (Hono: requestId/cors/error/rate-limit/session); tRPC middleware ở `@mera/trpc`; REST middleware ở `@mera/openapi/src/middleware/`.
- Host HTTP là **Hono** (`apps/server/src/api/app.ts`): tRPC ở `/trpc` (`api/trpc/`), webapi ở `/webapi` (`api/webapi/`), public REST ở `/api/v1` (`api/rest/` mount `@mera/openapi`). Không dùng Express.
- Service **không** nhận `req/res`; cần người gọi thì truyền `userId` tường minh.
- **Mọi lượt chat chạy qua `@mera/agent-runtime`** (tool tùy chọn); "Chat mode / Agent mode" là cờ per-conversation. Preset task (title/dịch/tóm tắt) gọi `@mera/model-runtime` thẳng, không qua runtime.
- Auth dùng **Better Auth** (`@mera/auth`): session phân giải ở tRPC context, middleware `userAuth` chỉ kiểm `ctx.userId`; service không đọc session/token. Procedure auth đặc thù ở `api/trpc/auth`.
- Mọi `catch` log kèm ngữ cảnh và ánh xạ sang `AppError`/`TRPCError`. Background job log, không rethrow.
- Pagination kiểu con trỏ (`limit`, `cursor`) cho message/document; không list vô hạn.
- SQL qua Drizzle, chỉ query tham số hoá; transaction cho ghi nhiều bảng.
- Wire contract ở `@mera/types` là nguồn duy nhất cho shape response; không leak row DB.

## tRPC

- `initTRPC` gọi **một lần** ở `@mera/trpc`; transformer `superjson`.
- Context: `{ db, user, services }`. Procedure công khai dùng `publicProcedure`, cần đăng nhập dùng `authedProcedure` (đã gắn `userAuth`).
- Lỗi qua `TRPCError` với `code` chuẩn; error formatter gắn `errorData` khi cause có `data`.
- Router ở `apps/server/src/api/trpc/<cap>/`, merge vào root router. Mount tại `/trpc` bằng `@hono/trpc-server`.
- Client ở `@mera/trpc/client`, dùng với React Query trong `apps/web`.

## Public REST API (`/api/v1`)

- App Hono ở `@mera/openapi`; spec OpenAPI 3.1 dựng từ zod (`z.toJSONSchema`) ở `src/spec.ts`; UI Scalar qua CDN. Đổi spec phải regenerate SDK (khi có).
- Envelope thành công: `{ success: true, data, message?, timestamp }`. DELETE trả `{ deleted, id }`.
- Lỗi: `{ success: false, code, message, details?, requestId }`; branch theo `code`, không theo `message`.
- Version trong path `/api/v1`; trong một major chỉ thay đổi tương thích ngược. Code lỗi chỉ thêm, không đổi tên.
- Auth bằng API key `X-API-Key` + scope; `Idempotency-Key` cho POST không an toàn lặp.

## Frontend

- Tổ chức theo **module**: `src/modules/<cap>/` (user | chat | knowledge | agent — tên khớp capability backend), mỗi module có `components/ hooks/ api/ store/` và **chỉ export qua `index.ts`**. Không dùng `features/`.
- Vite + React + Tailwind + shadcn/ui. Primitives chỉ ở `components/ui/`; không tự viết lại.
- Theme qua CSS variable/design token; không hex trực tiếp trong component.
- Gọi server qua tRPC client + React Query; một hook một truy vấn/mutation, invalidate khi mutate. (Lobehub dùng SWR; Mera chọn React Query vì tRPC hỗ trợ first-class — ghi rõ ở `REPO-RULES`.)
- Transport (trpc client, auth-client, base URL, chuẩn hoá lỗi) ở `src/libs/`; module gọi qua `modules/<cap>/api/`. Không state UI trong transport.
- SSE ở `src/libs/`, expose qua hook.
- Props là interface tường minh; không `React.FC`.
- Form: React Hook Form + zod resolver.
- i18n: chưa có; giữ copy ở module component, dành biên giới hook cho sau (Lobehub dùng `react-i18next`).

## Tests

- Đặt trong thư mục **`__tests__/`** cạnh code: `services/chat/__tests__/create.test.ts`. Không rải `*.test.ts` lẻ; `.spec.ts` cũ migrate dần.
- Backend: Vitest + Supertest với Postgres test thật; chỉ mock HTTP bên ngoài.
- Frontend: Vitest + Testing Library; phủ loading/success/error.
- E2E: Playwright cho login, chat, upload tài liệu.
- Sửa bug bắt đầu bằng test tái hiện lỗi.

## Git & review

- Một mối quan tâm một commit. Commit format-only tách khỏi commit logic.
- Không trộn rename với đổi hành vi.
- Migration forward-only, commit kèm code cần nó.

## Deviations so với Lobehub

| Chủ đề | Lobehub | Mera | Lý do |
|---|---|---|---|
| Framework | Next.js (RSC + App Router) | Vite SPA + Hono | không dùng Next; tRPC + React Query thay RSC |
| Backend HTTP | route handler Next (`src/app/(backend)`) | Hono app `apps/server` | một vỏ HTTP cho cả 3 bề mặt |
| Router naming | `routers/` + `router-hono/` | `api/{trpc,webapi,rest}` | nhìn tên biết transport nào |
| Frontend layout | `src/features/` | `src/modules/<cap>` | tên module khớp capability backend |
| Data fetching | SWR | React Query | tích hợp tRPC first-class |
| AI runtime | TS in-process | TS tự xây theo kiến trúc tham chiếu của Lobehub (không copy mã) | cùng ngôn ngữ, không service riêng |
| Package granularity | hàng trăm package theo feature | capability + package kỹ thuật | ít package hơn, ranh giới theo năng lực |
