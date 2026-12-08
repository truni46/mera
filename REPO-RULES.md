# Repo Rules (học từ Lobehub, scope: fullstack)

> Nguồn: [lobehub/lobehub](https://github.com/lobehub/lobehub) @ branch `canary` (khảo sát 2026-12-08).
> Bằng chứng là đường dẫn thật trong repo nguồn + tài liệu `docs/development/*` của họ.
> Đích: Vite/React 18 + Hono + PostgreSQL/Drizzle (xem `docs/architecture.md`).
> Rule này thay thế bộ dựa LibreChat trước đó.
>
> Lưu ý: chưa chạy mine số liệu (số file, tỉ lệ `any`…) như bộ cũ; các con số dưới đây là
> quota khi tôi đã kiểm chứng trực tiếp. Phần metrics chi tiết để lại cho một lượt mine sau.

## P0 — Bắt buộc

- **[R1] [P0] Không `any`; type tường minh; tái dùng type chung thay vì định nghĩa lại.**
  - Áp dụng: mọi TS trong `apps/`, `packages/`.
  - Bằng chứng: `tsconfig.json` `strict: true`; `docs/development/basic/feature-development.mdx` bước 2 (định nghĩa data model ở `packages/types`).
  - Cách làm:
    ```ts
    // trước
    function load(id: any) { return db.query(id); }
    // sau
    function load(id: string): Promise<Conversation | null> { return db.query(id); }
    ```

- **[R2] [P0] Test đặt trong `__tests__/` cạnh code, file `*.test.ts`.**
  - Không áp dụng: luồng e2e (để ở `e2e/`).
  - Bằng chứng: `apps/server/src/routers/lambda/__tests__/`, `packages/trpc/src/lambda/middleware/__tests__/`, `packages/trpc/src/middleware/databaseError.test.ts`.
  - Khác bộ cũ: `.spec.ts` rời → `__tests__/*.test.ts`.

- **[R3] [P0] `initTRPC` chỉ gọi một lần; dùng superjson transformer và context chuẩn.**
  - Bằng chứng: `packages/trpc/src/lambda/init.ts` (`initTRPC.context<LambdaContext>().create({ transformer: superjson })`), `packages/trpc/src/lambda/context.ts`.
  - Áp dụng: `@mera/trpc`; router capability chỉ `import { router, protectedProcedure } from '@mera/trpc'`.

- **[R4] [P0] Public REST có envelope + error code ổn định + version trong path.**
  - Bằng chứng: `docs/development/api/conventions.mdx` (envelope `{ success, data, … }`, error `{ code, message, details, requestId }`), `docs/development/api/versioning.mdx` (`/api/v1`, code lỗi chỉ thêm không đổi tên).

## P1 — Nên theo

- **[R5] [P1] Phân tầng backend: router → service → module → repository → model.**
  - Router chỉ validate + uỷ quyền + gọi service; service không đụng `req/res`.
  - Bằng chứng: `docs/development/basic/feature-development.mdx` (bảng 7 tầng), `apps/server/src/routers/`, `apps/server/src/services/`, `apps/server/src/modules/`.

- **[R6] [P1] Một nguồn contract/type chung (`@mera/types`), zod cho biên giới.**
  - Domain model độc lập, không dùng `$infer` của Drizzle làm type công khai.
  - Bằng chứng: `tsconfig.json` alias `@/types/*` → `packages/types/src/*`; `feature-development.mdx` bước 2.

- **[R7] [P1] Data layer tách: model (CRUD một bảng) và repository (query phức tạp) khác nhau.**
  - Bằng chứng: `packages/database/src/models/`, `packages/database/src/repositories/`.
  - Mera: theo đúng Lobehub — model/repository tập trung ở `packages/db`; capability chỉ là quy ước tên thư mục.

- **[R8] [P1] Mọi `catch` log kèm ngữ cảnh và ánh xạ sang lỗi có type.**
  - Bằng chứng: middleware `packages/trpc/src/middleware/{databaseError,upstreamError,userAuth}.ts`.
  - Cách làm: `@mera/trpc` middleware + `AppError` ở `@mera/config`.

- **[R15] [P1] Auth là hạ tầng xuyên tầng, không gom thành capability.**
  - Một provider (**Better Auth**); context phân giải session/API key → `ctx.user`; middleware `userAuth` chỉ kiểm `ctx.userId` rồi `throw TRPCError({code:'UNAUTHORIZED'})`.
  - `user` là domain riêng (`services/user/` + `routers/user/`), tách khỏi auth.
  - Bằng chứng: `src/auth.ts` + `src/libs/better-auth/define-config.ts` (`drizzleAdapter` + plugin), `src/app/(backend)/api/auth/[...all]/`, `packages/trpc/src/middleware/userAuth.ts`, `apps/server/src/routers/lambda/auth.ts`.

- **[R17] [P1] Middleware tách khỏi handler.**
  - HTTP middleware: `apps/server/src/api/middleware/` (Hono) — requestId/cors/error/rate-limit/session.
  - tRPC middleware: `@mera/trpc`; REST middleware: `@mera/openapi/src/middleware/`.
  - Handler (route/procedure/controller) không nhồi logic middleware.
  - Bằng chứng: `packages/trpc/src/middleware/*`, `packages/trpc/src/lambda/middleware/*`, `packages/openapi/src/middleware/`, `apps/server/src/router-hono/middlewares/`.

## P2 — Tùy

- **[R9] [P2] Monorepo pnpm namespace `@mera/*`; path alias trỏ vào `packages/*`.**
  - Bằng chứng: `pnpm-workspace.yaml`, `tsconfig.json` `paths` (`@/database/*`, `@/types/*`, `@/libs/trpc/*`, `@/server/*`).

- **[R10] [P2] Feature dir + file nhỏ một trách nhiệm; tách khi gánh trách nhiệm thứ hai.**
  - Bằng chứng: `apps/server/src/services/<domain>/`, `apps/server/src/routers/lambda/` nhiều file nhỏ kèm test.
  - Không áp dụng: module chỉ có một operation — đừng tạo file rỗng.

- **[R11] [P2] File tên ngắn nhất có thể (lý tưởng một từ); thư mục mang ngữ cảnh; `import type` là câu lệnh riêng.**
  - Tránh hậu tố thừa (`Service`/`Repository`/`Handler`) trong tên file. Giữ từ thực hành LibreChat; khớp Lobehub.
  - Bằng chứng: `packages/trpc/src/lambda/{init,context}.ts`; alias `@/database/*`; `feature-development.mdx` service/`src/services/agent.ts`.

- **[R12] [P2] Client logic ở module (`src/modules/<cap>/api/`) gọi tRPC client; state qua store (zustand slice).**
  - Bằng chứng: `src/services/*.ts` (`AgentService.updateAgentConfig` gọi `lambdaClient.agent.updateAgentConfig.mutate`), `src/store/`.
  - Mera: dùng React Query với tRPC client (Lobehub dùng SWR — deviation ghi ở `docs/conventions.md`).

- **[R13] [P3] Code tự diễn đạt; JSDoc chỉ cho logic không hiển nhiên/public API; không comment thuật lại.**
  - Bằng chứng: `packages/trpc/src/lambda/init.ts` (JSDoc public), `conversations/save.ts` JSDoc trên contract export.

- **[R14] [P2] Text hiển thị đi qua một hook i18n (react-i18next).**
  - Trạng thái Mera: **hoãn** — chưa có i18n; dành biên giới hook, không hardcode trong primitive dùng chung.

- **[R16] [P2] Router đặt theo transport; frontend đặt theo module.**
  - Backend: `apps/server/src/api/{trpc,webapi,rest}` — nhìn tên biết ngay tRPC / webapi / public REST.
  - Frontend: `apps/web/src/modules/<cap>` (user|chat|knowledge|agent), tên khớp capability backend; không dùng `features/`.
  - Là deviation có chủ đích so với `routers/` + `router-hono/` + `src/features/` của Lobehub (ghi ở `docs/architecture.md` §14).

## Do NOT copy

- Next.js App Router / RSC / `src/app/(backend)` — Mera không dùng Next.
- Chia package theo từng feature (hàng trăm package) — Mera gom theo capability.
- MongoDB-specific / tenant isolation — Mera dùng PostgreSQL.

## Kiến trúc tham chiếu (học, không copy mã)

Lobehub là nguồn **tham chiếu kiến trúc**, không phải nguồn package. Mera học cách họ tổ chức (layout, tầng, tRPC context, adapter LLM, agent runtime) rồi **tự viết**; không vendor/copy mã. Lý do: `LICENSE` là *LobeHub Community License* (Apache 2.0 + điều kiện) — phát triển/phân phối derivative work từ mã của họ cần giấy phép thương mại. Danh sách pattern nên học ở `docs/architecture.md` §16.

## Việc mine còn lại (khi làm sâu)

- Đo metrics như bộ cũ (số file, tỉ lệ `any`, số test) để có bằng chứng định lượng.
- Đọc `docs/development/basic/contributing-guidelines.mdx`, `oxlint.config.mts`, `prettier.config.mjs`, `stylelint.config.mjs` để chốt rule lint/format/import-order.
- Đọc `packages/openapi/src/*` để chốt chi tiết triển khai public REST.
