# CLAUDE.md

## Project Overview

Mera — ứng dụng AI Tutor: chat hội thoại với agent + RAG trên tài liệu.

- **Monorepo pnpm** (modular monolith): `apps/web` (Vite + React + TS + Tailwind v4 + shadcn), `apps/server` (Hono host + TS), `packages/*` (`@mera/*`).
- **AI chạy trong TypeScript** — không còn backend Python (đã gỡ).
- **DB**: PostgreSQL + Drizzle ORM; pgvector cho RAG.
- **HTTP**: một host Hono — `/trpc` (tRPC nội bộ), `/webapi` (SSE/file/health), `/api/v1` (Public REST), `/api/auth/*` (Better Auth).

> Tài liệu là nguồn sự thật, cập nhật trước khi đổi code:
> - `docs/architecture.md` — kiến trúc + lộ trình.
> - `docs/conventions.md` — quy ước (layout, naming, module, API, test).
> - `docs/data-model.md` — schema.
> - `REPO-RULES.md` — rule kèm bằng chứng.

---

## Behavioral Guidelines

Bias về cẩn trọng hơn tốc độ; task nhỏ thì dùng phán đoán.

### 1. Think Before Coding
- Không giả định. Nêu rõ giả định; nếu chưa chắc thì hỏi.
- Nhiều cách hiểu → trình bày, đừng chọn âm thầm.
- Có cách đơn giản hơn → nói ra; phản biện khi cần.
- Không rõ thì dừng lại, nêu chỗ đang mơ hồ.

### 2. Simplicity First
- Ít code nhất giải quyết được việc. Không trừu tượng hóa thứ dùng một lần.
- Không thêm tính năng ngoài yêu cầu, không "config cho tương lai".
- Không xử lý lỗi cho tình huống bất khả thi.
- 200 dòng mà rút được còn 50 → viết lại.

### 3. Surgical Changes
- Chỉ đụng thứ cần đụng; dọn đúng phần mình tạo ra.
- Không "cải thiện" code/lệnh/format xung quanh; không refactor thứ không hỏng.
- Theo style sẵn có. Thấy dead code lạ → nhắc, **không tự xóa**.
- Mỗi dòng thay đổi phải truy về đúng yêu cầu.

### 4. Goal-Driven Execution
- Định nghĩa tiêu chí thành công rồi lặp tới khi đạt.
- "Fix bug" → viết test tái hiện rồi làm nó pass. "Refactor" → test xanh trước và sau.
- Task nhiều bước → nêu plan ngắn kèm bước verify.

### 5. Never Read or Expose Secrets
- **Tuyệt đối không đọc/in giá trị nhạy cảm**: `.env`, `.env.local`, `.env.production`, credentials R2/DB/LLM/OCR, token, secret, JWT, password, API key.
- Gỡ lỗi env chỉ đọc **tên biến + có giá trị hay không** (vd `!!process.env.R2_ACCESS_KEY_ID`), không in giá trị.
- Không commit secret; không đưa giá trị nhạy cảm vào commit message, comment hay output.

### 6. Commits Need Approval
- **Không tự commit.** Chỉ *gợi ý* commit: tóm tắt thay đổi + message conventional đề xuất, rồi **chờ người dùng đồng ý** mới chạy `git commit`.
- Chỉ commit đúng phần người dùng đã duyệt; không gộp thay đổi ngoài phạm vi.

---

## Naming

- Hàm/biến/method: **camelCase** (`getCurrentUser`, `loadConversations`).
- Class/type/component: **PascalCase** (`AuthService`, `ChatMessage`).
- File: **tên ngắn** (thư mục mang ngữ cảnh) — `chat/create.ts`. Component React: PascalCase. Model file: camelCase số ít (`conversation.ts`).
- Cột DB: **camelCase trong nháy kép** (`"userId"`, `"createdAt"`) — không snake_case.
- Package: `@mera/<name>` lowercase.

## Architecture Patterns

### Monorepo layout

```
apps/web/       # Vite React SPA: src/modules/<cap>, components/, libs/, routes/
apps/server/    # Hono host: api/{middleware,trpc,webapi,rest}, services/, modules/
packages/       # @mera/{types,const,utils,db,config,auth,trpc,ai,context,file,rag,prompts,agent-runtime,openapi}
```

Phụ thuộc một chiều: `apps/*` → `packages/*`. Package **không** import `apps/*`.

### Capability = quy ước thư mục

Capability **không** phải một package. Nó là cặp thư mục khớp tên:

```
apps/server/src/api/trpc/<cap>/index.ts   # router mỏng: validate + quyền + gọi service
apps/server/src/services/<cap>/index.ts   # business logic + DB access (không đụng req/res)
packages/db/src/schemas/                  # bảng của mọi capability
```

Capability khác muốn đọc dữ liệu → gọi hàm public ở `services/<cap>/index.ts`, **không** import repository/model trực tiếp.

### Data layer (`@mera/db`)

- `schemas/` — pgTable (Drizzle), camelCase quoted; zod sinh bằng `drizzle-zod`.
- `models/` — CRUD một bảng. `repositories/` — query phức tạp, cross-table.
- Không leak row DB ra wire: map sang type ở `@mera/types`.

### Ranh giới AI

- `@mera/ai` — gọi model (providers, streaming, tokens, embeddings). Không HTTP, không DB, không tool.
- `@mera/context` — dựng ngữ cảnh. `@mera/agent-runtime` — vòng lặp agent.
- Mọi lượt chat chạy qua `@mera/agent-runtime`; preset task (title/dịch/tóm tắt) gọi `@mera/ai` thẳng.

---

## Error Handling

- Mọi `try/catch` phải log trước khi rethrow — không `except: raise` trống.
- Dùng `AppError`/`TRPCError` với `code` chuẩn; router/service ánh xạ lỗi có ngữ cảnh (id, hàm, việc đang làm).
- Background job (`setTimeout`/queue) log lỗi, **không** rethrow.
- Không `catch` rỗng; tối thiểu `catch (e)` rồi log.

## Comments

- **Write comments in English** (code, config, SQL — all of it).
- Only comment when code can't explain itself; prefer docstrings for functions/classes.
- No decorative separator lines (`// ----`, `// ====`, `// ****`).
- One line, `// <content>`.

## Frontend Conventions

- **Services** class-singleton (`export default new APIService()`).
- State: React Context cho auth; layout-level state qua `useOutletContext()`.
- Routing: React Router, `ChatLayout` bọc các route cần đăng nhập.
- Feature theo **module** `src/modules/<cap>` (user|chat|knowledge|agent), không dùng `features/`; transport ở `src/libs/`.
- `components/ui/` chỉ chứa shadcn primitive (lowercase, generated). Component feature ở `src/modules/<cap>/components/`. Import: `import { Button } from "@/components/ui/button"`.
- Cỡ chữ responsive: `html { font-size: clamp(13px, 1.061vw, 16px); }`.

## Environment

- Dùng **pnpm** (qua `corepack`), workspace `apps/*` + `packages/*`. Không `npm install` (không còn `package-lock.json`).
- **Frontend** dev server: port **5173**. **Server** (Hono): port **3001** (`BACKEND_PORT`). Cả hai đọc chung `.env`.
- Port 5173 bị chiếm → **hỏi người dùng** kill process cũ, không tự đổi port.

## Tests

- Đặt trong `__tests__/` cạnh code, file `*.test.ts` (không rải `*.test.ts` lẻ).
- Backend: Vitest + Supertest với Postgres thật; chỉ mock HTTP bên ngoài.
- Sửa bug bắt đầu bằng test tái hiện lỗi.
