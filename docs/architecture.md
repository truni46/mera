# Mera — Kiến trúc đích (modular monolith)

> Trạng thái: **đề xuất, chờ duyệt**. Chưa có code nào được thay đổi theo tài liệu này.
> Nguồn tham chiếu: [lobehub/lobehub](https://github.com/lobehub/lobehub) @ branch `canary`
> (khảo sát 2026-12-08). Bằng chứng prompt-by-prompt ở `REPO-RULES.md`.
> Tài liệu này thay thế phần kiến trúc trong `docs/conventions.md` bản cũ (dựa LibreChat).

## 1. Mục tiêu

- **Modular monolith**: một artifact triển khai, chia thành các module ranh giới rõ, có thể tách ra sau.
- **Gom feature theo capability** (một năng lực = một module), không theo từng feature nhỏ.
- **Ba bề mặt API**: tRPC (nội bộ, type-safe), RESTful WebAPI (streaming/file), Public REST `/api/v1` (OpenAPI).
- **Học layout thư mục của Lobehub**, dùng **Hono** làm host HTTP thống nhất cho cả ba bề mặt.

## 2. Phi mục tiêu

- Không copy phần Next.js App Router (`src/app/(backend)`), RSC — Mera không dùng Next. (Better Auth thì **dùng**, nhưng như một thư viện bên ngoài, không copy mã.)
- Không chia package tới mức feature (như Lobehub có hàng trăm package); gom theo capability.
- Không dùng backend AI bằng Python. AI chạy trong tiến trình TS, **tự xây theo kiến trúc tham chiếu của Lobehub** — không copy/vendor package của họ (xem §16).

> **Bỏ Python.** Mọi tham chiếu tới `services/ai` (FastAPI), `@mera/ai-client`, và proxy Python đã được gỡ khỏi tài liệu này.

## 3. Nguyên tắc

1. **Capability là đơn vị module**, thể hiện bằng **quy ước thư mục** (không phải một package riêng cho mỗi capability, theo đúng cách Lobehub làm): `apps/server/src/api/trpc/<cap>`, `apps/server/src/services/<cap>`, bảng của nó ở `packages/db/src/schemas/`.
2. **Hợp đồng tách khỏi cài đặt.** Domain model và wire type sống ở `packages/types`, không dùng `$infer` của Drizzle làm type công khai.
3. **Phụ thuộc một chiều.** `apps/*` → `packages/*`; package không import `apps/*`. Giao tiếp liên capability qua service facade, không đụng repository/schema của nhau.
4. **Type-safe đầu-cuối.** SPA gọi server qua tRPC client; không viết tay DTO cho đường nội bộ.
5. **Không có logic nghiệp vụ trong tầng HTTP.** Router/Hono route chỉ validate + ủy quyền + gọi service.

## 4. Layout đích

```
mera/
├── pnpm-workspace.yaml
├── package.json                 # root scripts: build, typecheck, test, dev
├── tsconfig.json                # path aliases trỏ vào packages/*
├── drizzle.config.ts
│
├── apps/
│   ├── web/                     # Vite React SPA (từ src/ hiện tại)
│   │   └── src/
│   │       ├── modules/<m>/     # user | chat | knowledge | agent (components,hooks,api,store)
│   │       ├── components/      # dùng chung: ui/ (shadcn) + composite
│   │       └── libs/  routes/  layouts/  stores/  styles/  utils/
│   └── server/                  # Hono host (một app Hono)
│       └── src/
│           ├── main.ts          # bootstrap (@hono/node-server)
│           ├── host.ts          # createServer(Hono) — một Hono phục vụ mọi bề mặt
│           ├── api/
│           │   ├── app.ts       # new Hono(): cors + error + mount /trpc, /webapi, /api/v1, /api/auth/*
│           │   ├── middleware/  # Hono middleware chung: requestId, cors, error, rate-limit, session
│           │   ├── trpc/<cap>/  # tRPC router + procedure handler   → /trpc
│           │   ├── webapi/<cap>/ # Hono route + handler (SSE/file)  → /webapi
│           │   └── rest/        # mount Public REST v1              → /api/v1
│           ├── services/<cap>/  # business logic + DB access (+ __tests__/)
│           ├── modules/<name>/  # engine không đụng DB (+ __tests__/)
│           └── utils/
│
├── packages/
│   ├── types/                   # @mera/types       — domain model + wire contracts + zod
│   ├── const/                   # @mera/const       — hằng số/enum dùng chung
│   ├── utils/                   # @mera/utils       — helper thuần (date, string, id, result)
│   ├── db/                      # @mera/db          — client + schemas + models + repositories
│   ├── config/                  # @mera/config      — env (zod), logger, AppError
│   ├── auth/                    # @mera/auth        — Better Auth: config + Drizzle adapter + client
│   ├── trpc/                    # @mera/trpc        — init, context, middleware, client
│   ├── model-catalog/            # @mera/model-catalog — dữ liệu tĩnh: ProviderCard + ModelCard (zero SDK)
│   ├── model-runtime/            # @mera/model-runtime — hành vi gọi model (xem §11): core, providers, errors
│   ├── observability/            # @mera/observability — OTel SDK + metadata-only traces/metrics/logs; Langfuse là OTLP backend (xem docs/observability.md)
│   ├── context/                 # @mera/context     — pipeline ngữ cảnh (chọn/nén lịch sử, ghép prompt)
│   ├── file/                    # @mera/file        — parser tài liệu (pdf/docx/xlsx/pptx/text)
│   ├── rag/                     # @mera/rag         — chunking + vector store + retrieval
│   ├── prompts/                 # @mera/prompts     — template prompt
│   ├── agent-runtime/           # @mera/agent-runtime — agent orchestration engine (không DB)
│   └── openapi/                 # @mera/openapi     — Public REST: routes/ controllers/ middleware/ spec.ts
│
├── e2e/
└── docs/
```

Ghi chú: `packages/sdk` (SDK sinh từ OpenAPI) chỉ thêm khi `/api/v1` ổn định và có nhu cầu tiêu thụ bên ngoài.
Test đặt trong `__tests__/` cạnh code (không rải `*.test.ts` lẻ). tRPC middleware + context ở `@mera/trpc`; REST handler ở `@mera/openapi/src/controllers/`.

## 5. Mô hình tầng

Ánh xạ từ bảng 7 tầng trong `docs/development/basic/feature-development.mdx` của Lobehub — nay khớp gần như 1:1:

| Tầng                | Vị trí Mera                       | Trách nhiệm                                                         | Lobehub tương ứng                     |
| ------------------- | --------------------------------- | ------------------------------------------------------------------- | ------------------------------------- |
| Client service      | `apps/web/src/modules/<m>/api/`   | logic frontend, gọi tRPC client                                     | `src/services/`                       |
| HTTP middleware     | `apps/server/src/api/middleware/` | Hono middleware chung (requestId, cors, error, rate-limit, session) | `src/app/(backend)/middleware/`       |
| WebAPI (Hono route) | `apps/server/src/api/webapi/`     | REST đặc thù: SSE, file, health, webhook                            | `src/app/(backend)/webapi/`           |
| tRPC router         | `apps/server/src/api/trpc/`       | entry, validate, ủy quyền, gọi service                              | `apps/server/src/routers/`            |
| tRPC middleware     | `packages/trpc/src/middleware/`   | `userAuth`/`databaseError`/`upstreamError`                          | `packages/trpc/src/middleware/`       |
| REST handler        | `@mera/openapi/src/controllers/`  | handler cho public REST (route → controller)                        | `packages/openapi/src/controllers/`   |
| Server service      | `apps/server/src/services/<cap>/` | business logic + DB access                                          | `apps/server/src/services/<domain>/`  |
| Server module       | `apps/server/src/modules/`        | module không đụng DB                                                | `apps/server/src/modules/`            |
| Repository          | `packages/db/src/repositories/`   | query phức tạp, cross-table                                         | `packages/database/src/repositories/` |
| DB model            | `packages/db/src/models/`         | CRUD một bảng                                                       | `packages/database/src/models/`       |
| Schema              | `packages/db/src/schemas/`        | định nghĩa bảng Drizzle                                             | `packages/database/src/schemas/`      |

Lobehub **giữ DB tập trung** ở `packages/database` và để router/service trong `apps/server`; Mera theo đúng cách này (chỉ đổi tên package thành `packages/db`). Ràng buộc "capability" được giữ bằng **quy ước tên thư mục** (`api/trpc/chat`, `services/chat`, `schemas` chia theo capability), không bằng cách tách package.

## 6. Capability modules

Một capability = một lát cắt dọc trải trên các thư mục chuẩn theo tên:

| Capability  | Routers               | Services              | Bảng (packages/db/src/schemas)                                                                           |
| ----------- | --------------------- | --------------------- | -------------------------------------------------------------------------------------------------------- |
| `user`      | `api/trpc/user/`      | `services/user/`      | `users`*, `userSettings`                                                                                 |
| `chat`      | `api/trpc/chat/`      | `services/chat/`      | `conversations`, `messages`                                                                              |
| `knowledge` | `api/trpc/knowledge/` | `services/knowledge/` | `documents` (cây folder qua `fileType='custom/folder'`), `files`/`globalFiles` (+ `chunks`/`embeddings`) |
| `agent`     | `api/trpc/agent/`     | `services/agent/`     | `agents` (+ bảng runtime)                                                                                |

\* `users` do domain `user` sở hữu; Better Auth ghi/đọc cùng bảng qua schema chung.

**Auth KHÔNG phải capability** — nó là hạ tầng xuyên tầng, đúng cách Lobehub làm:

- `packages/auth/` — provider **Better Auth**: `defineConfig` + `drizzleAdapter` (dùng schema của `@mera/db`), plugin, `auth-client` cho web.
- HTTP: mount `auth.handler` tại `/api/auth/*` trên app Hono.
- `packages/trpc` — middleware `userAuth` (chỉ kiểm `ctx.userId`) và **context** phân giải session/API key → `ctx.user`.
- `apps/server/src/api/trpc/auth/index.ts` — router **mỏng** cho procedure auth đặc thù (CLI pairing, scope…).
- `services/auth/` chỉ tạo khi có logic riêng (refresh, SSO, CLI pairing); **mặc định không có**.

Bảng Better Auth cần: `user`, `session`, `account`, `verification` (+ `apikey` nếu dùng plugin API key).

Quy tắc:

- Một capability có thể chứa nhiều feature; chỉ tách thêm khi thật sự độc lập.
- Capability khác muốn đọc dữ liệu → gọi hàm public trong `services/<cap>/index.ts`, không import `repositories`/`models` trực tiếp.
- AI runtime là TS: `packages/model-runtime` (adapters + streaming + token) + `packages/model-catalog` (card tĩnh) và `packages/agent-runtime` (engine vòng lặp, không DB).
- **Mọi lượt chat chạy qua `@mera/agent-runtime`** (theo Lobehub); tool là tùy chọn. "Chat mode / Agent mode" chỉ là cờ per-conversation, không phải nhánh code riêng. Ngoại lệ duy nhất: **preset task** (sinh title/dịch/tóm tắt/structured output) gọi `@mera/model-runtime` thẳng. Chi tiết §11.

## 7. Ba bề mặt API (host: Hono)

Cả ba mount trong một app Hono ở `apps/server/src/api/app.ts`. Ngoài ba bề mặt, **Better Auth** mount `auth.handler` tại `/api/auth/*` — hạ tầng xác thực, không tính là một bề mặt API. Middleware HTTP dùng chung (requestId, cors, error, rate-limit, session) ở `apps/server/src/api/middleware/`; tRPC middleware ở `@mera/trpc`; REST middleware ở `@mera/openapi/src/middleware/`.

### 7.1 tRPC nội bộ — `/trpc`

- Hạ tầng ở `@mera/trpc`: `initTRPC` gọi **một lần**, transformer `superjson`, error formatter gắn `errorData`; `baseProcedure` đã gắn `databaseError`/`upstreamError`; `publicProcedure`/`authedProcedure` gắn `userAuth`.
- Context (`apps/server/src/api/trpc/context.ts`): `{ db, user, services }` — service inject vào context theo kiểu Lobehub.
- Router viết ở `apps/server/src/api/trpc/`, merge vào root router.
- Adapter: **`@hono/trpc-server`** mount tại `/trpc`.
- Client: `@mera/trpc/client` + React Query cho `apps/web`.

### 7.2 RESTful WebAPI — `/webapi`

- Hono route ở `apps/server/src/api/webapi/`: SSE chat streaming (`streamSSE`), upload/download file, health, webhook.
- Chỉ dùng cho thứ không hợp tRPC (transport đặc thù), không có logic — gọi service.

### 7.3 Public REST — `/api/v1`

- App Hono riêng ở `@mera/openapi` (`new Hono().basePath('/api/v1')`), mount vào `apps/server` qua `createRestApp(deps)` — deps inject service + auth, giữ package không đụng DB.
- Spec OpenAPI 3.1 dựng từ zod (`z.toJSONSchema`) ở `src/spec.ts` → `GET /openapi.json`; UI Scalar ở `/docs` (Scalar tải qua CDN, không thêm dep). Không dùng `hono-openapi` (xem §14).
- Auth bằng API key `X-API-Key` (service `services/apiKey`, hash sha256). `scopes` chưa enforce. Version ghi trong path.
- Envelope `{ success, data, timestamp }`, lỗi `{ success:false, code, message, requestId }`, cursor pagination (`limit` ≤200, `cursor` = timestamp). `Idempotency-Key` chưa làm.
- Error code ổn định, chỉ thêm không đổi tên. Hiện có `/health`, `/me`, `/conversations`, `/conversations/{id}`, `/conversations/{id}/messages`.

## 8. Database & data access

- `@mera/db`: khởi tạo Drizzle client, đọc `DATABASE_URL`; chứa **schemas/** (pgTable, camelCase quoted), **models/** (CRUD một bảng), **repositories/** (query phức tạp, transaction nhiều bảng); cấu hình migration (forward-only).
- Service trong `apps/server` gọi model/repository của `@mera/db`.
- Không leak row DB ra wire: repository trả domain type, service map sang wire type ở `@mera/types`.

## 9. Contracts & types

- `@mera/types`: domain model độc lập + wire contract + zod schema cho mọi thứ qua biên giới (request, env, response tích hợp LLM).
- Một khái niệm một shape; check `@mera/types` trước khi định nghĩa DTO mới.
- `import type` là câu lệnh riêng; không `import { X, type Y }`.

## 10. Config / env / logger

- `@mera/config`: parse env bằng zod (fail fast), logger có cấu trúc, class `AppError` + `notFound`/`errorHandler`; expand `${VAR}` trong `.env` (dotenv-expand); gồm env cho Better Auth (`AUTH_SECRET` — optional, Better Auth tự fallback ở dev), `JWKS_KEY`/`INTERNAL_JWT_EXPIRATION` cho JWT nội bộ, base URL, key provider.
- Không đọc `process.env` rải rác; mọi nơi import từ `@mera/config`.
- Observability là **opt-in** (`ENABLE_TELEMETRY=1`, mặc định tắt): `@mera/observability` dựng OTel SDK (traces/metrics/logs) và instrumentation HTTP/tRPC/pg/LLM/agent/tool; logger pino có hook sink + trace/span id để bridge sang OTel Logs. Chỉ ghi metadata, **không bao giờ** ghi prompt/completion/tool arguments/output/SQL/headers/API key. App gửi OTLP tới `otel-collector`; collector fan-out traces → Tempo + Langfuse self-host (OTLP, không dùng Langfuse SDK), metrics → Prometheus, logs → Loki; Grafana đọc cả ba. Chi tiết + compose overlay: `docs/observability.md`.

## 11. AI runtime (TypeScript)

- AI chạy trong tiến trình TS; **không có backend Python**.

### `@mera/model-runtime` — hạ tầng model (hành vi)

Tương ứng `model-runtime` của Lobehub, gồm cả `fetch-sse` + `token-estimator` (chưa tách riêng):

| Cây con      | Vai trò                                                                                                                                                                                                                                                                                       |
| ------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `core/`      | `ModelRuntime` (wrapper: hooks vòng đời, lỗi typed), `createOpenAICompatibleRuntime` + `createAnthropicCompatibleRuntime` (factory), `generateObject` (structured output qua json_schema/tool call), `debug` (log namespace + raw dump), `stream`/`anthropicStream` (chuẩn hoá chunk → event) |
| `providers/` | **mỗi provider một thư mục** `providers/<id>/index.ts`, khai báo `params` (endpoint, quirk transport) rồi export biến runtime factory (`openaiRuntime`, `anthropicRuntime`, …); map `ProviderId` → factory ở `providers/index.ts`                                                             |
| `errors/`    | `RuntimeError` + `RuntimeErrorType` + phân loại lỗi upstream                                                                                                                                                                                                                                  |

OpenAI-compatible là đường mặc định (`createOpenAICompatibleRuntime`); provider nói **Anthropic Messages API** dùng `createAnthropicCompatibleRuntime` (Anthropic, và các route Anthropic-compatible của DeepSeek/MiniMax/Moonshot/Kimi). Quirk của hãng nằm trong `params` của thư mục provider theo cấu trúc Lobehub: `chatCompletion.handlePayload` để chuẩn hoá body trước khi gửi, `chatCompletion.excludeUsage`/`noUserId` cho quirk transport, `constructorOptions.defaultHeaders` cho header cố định của hãng, `models.parse`/`transform` cho catalog khác shape, `errorType` để đổi phân loại lỗi auth (`invalidAPIKey`) và fallback nghiệp vụ (`bizError`; lỗi context/rate/5xx vẫn giữ type riêng), `generateObject` (`useToolsCalling`, `handleSchema`, `handlePayload`), `debug` (`chatCompletion`/`generateObject` bật raw dump); `contextPreFlight` thêm sau.

`generateObject` chạy trên chính stream `chat` của provider: mặc định gửi `response_format: json_schema` rồi parse JSON text; nếu hãng từ chối `json_schema` thì thử lại một lần bằng forced tool call (`useToolsCalling: true` cho DeepSeek; Anthropic luôn dùng tool call). Kết quả trả `{ object, usage }`; lỗi parse là `RuntimeError(ProviderError)` và **không** kèm output của model. `debug` có hai tầng: namespace `mera-model-runtime:<provider>:<capability>` bật bằng `DEBUG=mera-model-runtime:*` chỉ log metadata; raw body/chunk dumps chỉ chạy khi `params.debug` trả true (provider dùng `providerDebug()` → bật namespace `...:<capability>:raw`), stream được `tee()` để bản debug không tiêu thụ chunk của luồng thật. Raw dump chứa prompt/output nên tuyệt đối không bật ở production; headers/API key không bao giờ vào log.

**Ranh giới payload / options** (theo Lobehub): `ChatPayload` là ý định trung lập (`reasoningEffort`, `thinkingBudget`, `toolChoice`, `responseFormat`, sampling, tools) — provider dịch sang field của hãng trong `handlePayload`; `RequestOptions` là chuyện vận chuyển (`signal`, `headers`, `user`, `metadata`, `onUsage`) và **không** được serialize, trừ khi provider chủ động map (Anthropic đưa `user` vào `metadata.user_id`). Lobehub tách payload theo **năng lực** (`chat`, `createImage`, `createVideo`, `tts`, `asr`, `embeddings`, `generateObject`), không tách theo modality trong chat — Mera giữ cùng cách.

`AIModelRuntime` là interface mỗi provider implement. **Mọi năng lực đều optional** — `chat`, `generateObject`, `generateImage`, `generateVideo`, `textToSpeech`, `transcribe`, `decide`, `rerank`, `listModels` — provider chỉ khai cái nó phục vụ; `ModelRuntime` biến method thiếu thành lỗi `CapabilityNotSupported`. Embedding chưa nằm trong runtime: integration tạm ở `apps/server/src/integrations/ai/embeddings.ts`, sẽ thiết kế lại theo LobeHub trước khi đưa vào `@mera/model-runtime`.

`listModels()` (học từ Lobehub): runtime gọi `GET {baseURL}/models` và trả **mọi** entry (`ModelInfo[]`) — không lọc, vì một provider phục vụ cả model chat lẫn embedding/image/audio. Runtime **không cache** — service `aiProvider` cache theo `(userId, provider)` 5 phút, xoá cache khi user lưu/xoá key, lỗi mạng thì log rồi fallback về danh sách tĩnh `KNOWN_MODELS`. Hầu hết provider chỉ trả `{ id, created, owned_by }`; factory OpenAI-compatible nhận thêm `models.parse(body)` cho provider có catalog giàu hơn — hiện OpenRouter đọc được `architecture.input_modalities/output_modalities`, `pricing.prompt/completion/input_cache_read/input_cache_write`, `context_length`, `max_completion_tokens` và `created`, quy giá về USD / 1M token. Với provider không công bố metadata (OpenAI, Anthropic, Google, DeepSeek), service nạp thêm catalog công khai **models.dev** (`integrations/ai/modelsDev.ts`, MIT, cache 24h **theo từng provider shard** của v2 `experimental/v2.0/providers/{id}.json`, lỗi thì dùng bản cũ) để điền modalities/giá/context/release cho các id đang có. Card tĩnh trong `@mera/model-catalog` vẫn được ưu tiên hơn models.dev; metadata live của provider được ưu tiên hơn cả hai. Trước khi tra, id live được chuẩn hoá: bỏ prefix `models/`, hậu tố ngày `-YYYYMMDD` / `-YYYY-MM-DD`, và variant `:free`/`:beta`… để khớp card/models.dev. Tầng server phân loại `type` từ id, đặt `name` (card tĩnh → models.dev → chuẩn hoá id), gộp metadata vào `AvailableModel`, rồi `GET /webapi/models` trả về gom theo provider cho mọi loại model.

BYOK: runtime **không** đọc env/DB, chỉ nhận `{ apiKey, baseUrl }`. Service ở `apps/server` đọc cấu hình provider của user (giải mã key) rồi truyền xuống. **API key provider không tồn tại trong `.env`**: `.env` chỉ còn `LLM_PROVIDER`/`LLM_MODEL` (thứ hạng mặc định trong composer) và base URL của OpenRouter/Ollama/vLLM; mọi credential đến từ bảng `aiProviders`.

Nguyên tắc: **không** biết HTTP, **không** đọc DB, **không** biết tool/agent, **không** giữ vector — chỉ "gọi model".

### `@mera/model-catalog` — dữ liệu model (tĩnh)

Tương ứng `model-bank` của Lobehub: `ProviderCard` + `ModelCard`, zero SDK (web đọc được mà không kéo adapter).

| Cây con             | Vai trò                                                                                                                                             |
| ------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------- |
| `const/provider.ts` | `ProviderId` — khoá định danh dùng chung với runtime                                                                                                |
| `providers/`        | `ProviderCard`: id, tên, `defaultBaseUrl`, `showModelFetcher`, api key url — hiện có OpenAI, Anthropic, DeepSeek, OpenRouter, Google, Ollama, vLLM  |
| `models/`           | `ModelCard`: id, khả năng, `inputModalities`/`outputModalities`, context window, `maxOutput`, giá (gồm `textInput_cacheRead`), `releasedAt`, `type` |

Ranh giới: **card = mô tả, factory = hành vi**. Catalog không import runtime; runtime chỉ import `ProviderId` (và tra card khi cần giá/limit). Thêm provider = thêm card + một entry trong `providerRuntimeFactories` — compiler ép, vì map có kiểu `Record<ProviderId, AIModelRuntimeFactory>`.

### `@mera/context` — pipeline ngữ cảnh

Chọn/nén lịch sử, ghép system prompt + context trước khi gọi model (pattern `context-engine` của Lobehub). Dùng bởi chat và agent; nhận dữ liệu qua tham số, không đọc DB.

### `@mera/agent-runtime` — engine vòng lặp (chạy cho MỌI lượt chat)

Pattern `agent-runtime` của Lobehub. "Brain" là `GeneralChatAgent` (quyết định bước kế), "engine" là `AgentRuntime` (thực thi instruction). Không đụng DB.

| Vai trò               | Nội dung                                                                                     |
| --------------------- | -------------------------------------------------------------------------------------------- |
| Vòng lặp plan–execute | `call_llm` → (có tool_call?) → `call_tool`/`call_tools_batch` → nạp kết quả → lặp → `finish` |
| Gọi tool              | theo **tool registry** (interface + đăng ký); tool cụ thể do service cấp                     |
| Human-in-the-loop     | cổng duyệt trước tool nguy hiểm; tạm dừng/chờ duyệt                                          |
| Kiểm soát bước        | step budget, timeout, số vòng tối đa, chống lặp tool                                         |
| Nén ngữ cảnh          | gọi `@mera/context` khi vượt ngưỡng                                                          |
| Tổng hợp usage        | gom token/cost cả lượt (số từng lời gọi do `@mera/model-runtime` cấp)                        |
| Multi-agent           | `GroupOrchestration`: supervisor + executor (giai đoạn sau)                                  |

Không đụng DB; dùng `@mera/model-runtime` gọi model, `@mera/context` dựng context, `@mera/prompts` template. Không chứa tool cụ thể.

**Mọi lượt chat đều đi qua runtime** (giống Lobehub). Khác biệt không nằm ở "có agent hay không" mà ở **Chat Mode** (cờ per-conversation):

- **Chat mode**: tắt tool, không memory/runtime env → vòng lặp chỉ `call_llm → finish`.
- **Agent mode**: bật tool + memory + runtime env → agent làm việc tự chủ.

Một lượt chat đi qua: `api/trpc/chat` (hoặc `api/webapi/chat` cho SSE) → `services/chat` → `@mera/agent-runtime` → `@mera/context` (dựng ngữ cảnh) → `@mera/model-runtime` (gọi model, stream) → `services/chat` lưu vào `@mera/db`.

**Ngoại lệ — preset task** (sinh title, dịch, detect ngôn ngữ, tóm tắt, structured output): gọi thẳng `@mera/model-runtime`, **không** qua runtime agent.

### Khác

- `@mera/file`: parser tài liệu (pdf/docx/xlsx/pptx + text) cho knowledge.
- **`@mera/rag`**: chunking + vector store (pgvector) + retrieval. Dùng embedding integration ở server (`integrations/ai/embeddings.ts`) để sinh vector cho tới khi capability embedding được thiết kế lại trong `@mera/model-runtime` theo LobeHub; RAG **không** tự gọi model.
- RAG/embedding/OCR: tự xây (parser + pgvector) — xem §15.

### Pipeline knowledge (upload → parse → chunk → embed)

Giống LobeHub nhưng gọn cho một process:

1. **Upload** (`POST /webapi/knowledge/documents/upload`, multipart field `files`) → ghi bytes vào object storage (local `data/uploads` hoặc R2), dedupe theo sha256 qua `globalFiles`, rồi tạo `files` + `documents` (`sourceType='file'`).
2. **Chạy nền** (`services/knowledge/pipeline.ts`): `parse` (`@mera/file`) → `chunk` (`@mera/rag`) ghi `chunks`/`documentChunks` (task `chunking`), rồi `embed` (OpenAI-compatible qua `integrations/ai/embeddings.ts`) ghi `embeddings` (task `embedding`). Mỗi bước là một row `async_tasks`.
3. Trạng thái pipeline nằm trong `documents.metadata` (`embeddingStatus`/`embeddingError`/`chunkCount`) để frontend poll qua `knowledge.documentGet`.

Giống LobeHub, mỗi bước là một `async_tasks` row và được kích qua **HTTP async router** (server-to-server) chứ không chạy trong request upload: route nội bộ ở `apps/server/src/api/webapi/async.ts` (`POST /webapi/async/knowledge/{chunk,embed}`), xác thực bằng **JWT nội bộ RS256** (`Authorization: Bearer`, ký từ `JWKS_KEY`, hạn `INTERNAL_JWT_EXPIRATION` mặc định `30s`) — tách hẳn khỏi `AUTH_SECRET` giống LobeHub. Phía server ký token trong `services/knowledge/trigger.ts` và gọi tới `INTERNAL_APP_URL`. Endpoint `chunk` parse rồi chunk, sau đó tự gọi tiếp endpoint `embed`. Khác LobeHub: Mera chạy chung một process (chưa tách worker riêng), nên async router chỉ tách request, không tách tiến trình.

Storage dùng chung một adapter `S3`-compatible (local + R2) ở `apps/server/src/common/storage/`.

### Retrieval (đường truy vấn RAG)

1. `knowledge.search` (tRPC, cần đăng nhập) — input `{ query, documentIds?, topK?, minScore? }`. `services/knowledge/retrieval.ts` sinh vector cho câu hỏi (`@mera/model-runtime`), lấy các chunk gần nhất từ pgvector (`searchChunks`, cosine `<=>`), rồi xếp hạng và cắt bớt (`@mera/rag`).
2. **Tiêm ngữ cảnh vào chat**: một lượt chat có thể mang `documentIds`; server truy hồi chunk của các tài liệu đó, dựng khối tham chiếu (`@mera/context`), ghép vào system prompt (`@mera/agent-runtime`), và trả về các chunk như trích dẫn nguồn.

Khác LobeHub: LobeHub lưu quan hệ tài liệu–hội thoại trong bảng (`topicDocuments`) và truy hồi theo đó; Mera v1 truyền `documentIds` theo từng lượt rồi truy hồi trực tiếp (bảng `conversation_documents` đã dựng sẵn, sẽ nối vào sau khi cần "đính kèm cố định" theo hội thoại).

### Lượt chat (SSE)

`POST /webapi/chat/completions` (SSE, cần đăng nhập) lưu message người dùng, dựng ngữ cảnh RAG nếu có `documentIds`, chạy lượt qua `@mera/agent-runtime` (model lấy từ `provider`/`model` trong body — validate với `GET /webapi/models`, chỉ nhận `type: 'chat'` — nếu không có thì dùng mặc định env, luôn bằng key BYOK của user), rồi lưu message trả lời kèm `model` đã dùng. `agentId` tuỳ chọn gắn agent của user vào conversation (`conversations.agentId`) và đưa `instructions` của agent vào runtime; `null` là trợ lý mặc định. Sự kiện phát ra: `{chunk}`, `{thinking}`, `{title}`, `{sources}`, `{done, fullResponse, sources}`, `{error}` — khớp với client web hiện có. (Trước đây lượt chat do service Python phục vụ; nay đã port sang TS.)

## 12. Mapping directory Lobehub → Mera

| Lobehub                                                   | Mera                                              | Ghi chú                                                |
| --------------------------------------------------------- | ------------------------------------------------- | ------------------------------------------------------ |
| `apps/server/src/{routers,services,modules,utils}`        | `apps/server/src/{api,services,modules,utils}`    | router gom vào `api/{trpc,webapi,rest}` theo transport |
| `src/` (Next + SPA)                                       | `apps/web/src/`                                   | frontend theo `modules/` (không dùng `features/`)      |
| `src/app/(backend)/webapi`                                | `apps/server/src/api/webapi/`                     | Hono route thay Next route handler                     |
| `packages/database`                                       | `packages/db`                                     | đổi tên (schemas/models/repositories tập trung)        |
| `packages/trpc`                                           | `packages/trpc`                                   | giữ                                                    |
| `src/auth.ts` + `src/libs/better-auth/`                   | `packages/auth`                                   | config Better Auth + Drizzle adapter + client          |
| `packages/types`                                          | `packages/types`                                  | giữ                                                    |
| `packages/const`                                          | `packages/const`                                  | giữ                                                    |
| `packages/utils`                                          | `packages/utils`                                  | giữ                                                    |
| `packages/file-loaders`                                   | `packages/file`                                   | parser tài liệu                                        |
| `server/modules/ContentChunk` (+`services/chunk`)         | `packages/rag` + `services/knowledge/pipeline.ts` | chunking + pipeline                                    |
| `server/modules/S3`                                       | `apps/server/src/common/storage`                  | adapter object storage (local + R2)                    |
| `packages/prompts`                                        | `packages/prompts`                                | giữ                                                    |
| `packages/model-runtime` (+`fetch-sse`,`token-estimator`) | `packages/model-runtime`                          | giữ tên; gom `fetch-sse`/`token-estimator` vào `core/` |
| `packages/model-bank`                                     | `packages/model-catalog`                          | tách riêng: dữ liệu tĩnh, zero SDK                     |
| `packages/context-engine`                                 | `packages/context`                                | tách riêng khỏi `ai`                                   |
| `packages/agent-runtime`                                  | `packages/agent-runtime`                          | giữ                                                    |
| `packages/openapi` (+`sdk`)                               | `packages/openapi` (+`sdk` sau)                   | giữ                                                    |
| `packages/business-server`                                | `apps/server/src/services/`                       | Mera chưa cần tách cloud business                      |
| `packages/app-config` + `packages/env`                    | `packages/config`                                 | gộp                                                    |
| path aliases `@/database/*`, `@/types/*`…                 | aliases `@mera/*`                                 | theo tsconfig root                                     |

## 13. Lộ trình migration

| Phase | Việc                                                                                                                                               | Cổng verify                                 |
| ----- | -------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------- |
| 1     | Viết lại `docs/conventions.md` + `REPO-RULES.md` theo Lobehub; thống nhất tài liệu này                                                             | docs nhất quán                              |
| 2     | ✅ Scaffold pnpm workspaces + tsconfig aliases; chuyển `src/`→`apps/web`, `backend/`→`apps/server`, `shared/`→`packages/types`; đổi host sang Hono | `pnpm -r typecheck` + build web/server xanh |
| 3     | `packages/db` + `packages/config`; rút schema/model/repository khỏi module vào package                                                             | test DB hiện có pass                        |
| 4     | ✅ `packages/auth` (Better Auth) + `packages/trpc`: init/context/middleware; mount `/trpc` + `/api/auth/*`                                         | router `user` chạy end-to-end qua client    |
| 5     | ✅ Migrate từng capability: **user ✅ chat ✅ knowledge ✅ agent ✅** (routers + services)                                                         | spec của capability xanh sau mỗi lần        |
| 6     | ✅ `packages/openapi`: Public REST `/api/v1` (health/me/conversations/messages)                                                                    | spec OpenAPI 3.1 + e2e với API key          |
| 7     | ✅ Dọn controller/Express cũ (Hono giữ toàn bộ)                                                                                                    | `pnpm -r typecheck` + test xanh             |

### User Memory (tính năng sau migration — chạy theo stage, xem §3.6 data-model)

| Stage | Việc                                                                                                       | Cổng verify |
| ----- | ---------------------------------------------------------------------------------------------------------- | ----------- |
| M1    | Schema lõi: `userMemories` + `userMemoryOperations` + index HNSW                                           | ✅          |
| M2    | Lớp cấu trúc: identities / preferences / activities / contexts / dossiers / entities / entityNames / edges | ✅          |
| M3    | Persona: `userMemoryPersonaDocuments` + histories                                                          | ✅          |
| M4    | `services/memory`: extract / consolidate / recall / entity-resolve                                         | ✅          |
| M5    | Hook recall vào `@mera/context` + `AgentRuntimeConfig.memoryContext` (chat + agent turn)                   | ✅          |
| M6    | Router `memory.*` + review queue                                                                           | ✅          |
| M7    | Settings (`user_settings.memory` + `agents.chatConfig.memoryEnabled`) + panel `modules/memory`             | ✅          |
| M8    | Test + e2e + cập nhật docs                                                                                 | ✅          |

Memory recall chạy khi user bật memory, hoặc agent của hội thoại bật (`chatConfig.memoryEnabled`).
Extraction chạy nền qua async router sau lượt chat khi user đã bật; nó cũng resolve entity và ghi cạnh
`mentions` vào đồ thị. Memory Agent chat ở `/webapi/memory/chat`. Còn lại: regroup contexts/dossiers định
kỳ và persona writer.

## 14. Deviations & tradeoff

- **pnpm + workspaces**: churn toolchain lớn nhất (bỏ `package-lock.json`, thêm `pnpm-lock.yaml`). Đổi lại: build/typecheck theo package, ranh giới phụ thuộc rõ.
- **Host Hono thay Express** (và thay Next route handler của Lobehub): một vỏ HTTP cho cả 3 bề mặt, `@hono/trpc-server` + `hono-openapi` dùng đúng tooling public REST của Lobehub. Đổi lại: bỏ Express hiện có (nhỏ, churn thấp).
- **Tên router theo transport** `api/{trpc,webapi,rest}` thay `routers/` + `router-hono/` của Lobehub — nhìn tên biết ngay cái nào là tRPC / webapi / REST.
- **Spec OpenAPI**: dựng bằng zod (`z.toJSONSchema`) + Scalar qua CDN thay vì `hono-openapi`/`@scalar/hono-api-reference` — ít dependency hơn, cùng kết quả (spec 3.1 + UI).
- **Frontend theo module** `apps/web/src/modules/<cap>` thay `src/features/` của Lobehub — tên module khớp capability backend.
- **Không copy mã Lobehub**: repo là _LobeHub Community License_ (Apache 2.0 + điều kiện); phân phối derivative work từ mã của họ cần giấy phép thương mại. Mera **học kiến trúc rồi tự viết**, không vendor → tránh ràng buộc này.
- **Public REST v1** phải giữ ổn định lâu dài (chỉ thêm, không phá) — cần kỷ luật versioning ngay từ đầu.

## 15. Quyết định còn mở

1. `packages/sdk` — sinh SDK ngay phase 6 hay để sau khi có người tiêu thụ?
2. Auth: bật plugin Better Auth nào trước (email/password, apiKey, magicLink, SSO)?
3. RAG/embedding/OCR (Python cũ) — thay bằng TS (parser + pgvector) hay dùng dịch vụ ngoài?
4. ✅ Lớp AI tự xây: `@mera/model-runtime` (factory OpenAI-compatible; adapter first: deepseek/openai/openrouter) + `@mera/model-catalog` (card tĩnh).

## 16. Kiến trúc tham chiếu từ Lobehub (học để tự xây)

Lobehub là **nguồn tham chiếu kiến trúc**, không phải nguồn package. Mera **không copy/vendor mã của họ** (xem §14) — ta học cách họ tổ chức rồi tự viết. Khảo sát `canary` 2026-12-08.

### Pattern học để áp

| Nguồn (Lobehub)                              | Pattern                                                                                                            | Mera tự xây                                             |
| -------------------------------------------- | ------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------- |
| `apps/server/src/{routers,services,modules}` | router mỏng + service logic + module không DB                                                                      | `apps/server/src/{api,services,modules}`                |
| `packages/trpc`                              | `initTRPC` một lần; context chứa auth/db/service; middleware `userAuth`/`databaseError`/`upstreamError`            | `packages/trpc`                                         |
| `src/libs/better-auth` + `src/auth.ts`       | Better Auth `defineConfig` + `drizzleAdapter` (schema chung) + plugin; middleware `userAuth` chỉ kiểm `ctx.userId` | `packages/auth`                                         |
| `packages/database`                          | tách schema / model (CRUD một bảng) / repository (cross-table)                                                     | `packages/db`                                           |
| `packages/model-runtime`                     | một adapter mỗi nhà cung cấp LLM sau interface chung (`AIModelRuntime`), stateless                                 | `packages/model-runtime`                                |
| `packages/model-bank`                        | registry provider/model tĩnh, tách khỏi hành vi                                                                    | `packages/model-catalog`                                |
| `packages/agent-runtime`                     | state machine plan–execute, tool call, human-in-the-loop                                                           | `packages/agent-runtime`                                |
| `packages/context-engine`                    | pipeline xử lý ngữ cảnh (chọn/nén lịch sử)                                                                         | `packages/context`                                      |
| `packages/token-estimator`                   | ước lượng token theo provider                                                                                      | `packages/model-runtime` (chưa tách)                    |
| `packages/fetch-sse`                         | streaming SSE                                                                                                      | `packages/model-runtime` (`core/stream`) / `api/webapi` |
| `packages/file-loaders`                      | parser tài liệu tách khỏi OCR                                                                                      | `@mera/file` (mới) / service knowledge                  |
| `packages/openapi`                           | app Hono + spec OpenAPI sinh ra, auth bằng API key                                                                 | `packages/openapi`                                      |

### Tài liệu nên đọc ở repo họ

- `docs/development/basic/architecture.mdx` — tổng quan tầng.
- `docs/development/basic/folder-structure.mdx` — layout thư mục.
- `docs/development/basic/feature-development.mdx` — bảng 7 tầng + quy trình thêm feature.
- `docs/development/api/*` — chuẩn REST công khai (envelope, error code, versioning).
- Mã để học pattern: `packages/trpc/src/lambda/{init,context}.ts`, `packages/{model-runtime,agent-runtime}/src`, `apps/server/src/routers/lambda/index.ts`.

## 17. Host framework — Hono (đã chốt)

**Quyết định (2026-12-08): dùng Hono** làm host HTTP duy nhất cho cả ba bề mặt.

Lý do:

- Một middleware chain dùng chung (auth/requestId/rate-limit/log/error) cho `/trpc`, `/webapi`, `/api/v1`.
- `@hono/trpc-server` mount tRPC; `hono-openapi` + zod sinh OpenAPI cho public REST — đúng bộ tool Lobehub đang dùng cho `/api/v1`.
- Hỗ trợ SSE sẵn (`streamSSE`) cho chat streaming; chạy trên Node (`@hono/node-server`) và cả edge.
- tRPC không gắn framework (adapter `fetch`), nên đổi host không đụng code router/procedure.

Đánh đổi: bỏ Express hiện tại; ecosystem Hono nhỏ hơn Express; error format vẫn tách theo bề mặt (tRPC `TRPCError` vs REST envelope) — thống nhất được **vỏ + middleware + zod validation**, không thống nhất được **định dạng phản hồi** (cố ý).

### 17.1 Chuyển tiếp Phase 2 (thực tế đang dựng)

Giai đoạn chuyển tiếp (Phase 2–5) từng dùng **một Node server** phục vụ cả Hono (bề mặt mới) lẫn Express legacy (`/api/v1`). Phase 7 đã gỡ nhánh Express: `host.ts` chỉ còn **Hono** cho mọi bề mặt (`apps/server/src/api/`), `/api/v1/health` chuyển sang `api/rest/health.ts`. `@mera/openapi` (public REST) vẫn **chưa mount** — dành cho Phase 6.

### 17.2 Scaffold đã dựng (Phase 2, 2026-12-08)

- **pnpm** (`corepack pnpm`), workspace `apps/*` + `packages/*`; root `package.json` là workspace root thuần.
- **tsconfig**: một `tsconfig.base.json` ở root (paths `@mera/*`, không dùng `packages/tsconfig`); mỗi package extends.
- **`.npmrc`**: `public-hoist-pattern[]=@types/*` — bắt buộc để `react-icons` resolve `React.SVGAttributes` dưới layout pnpm.
- **Packages**: `types` (từ `shared/`) + skeleton `const|utils|config|db|auth|trpc|ai|context|file|prompts|agent-runtime|openapi` (chưa có nội dung).
- **Host**: `apps/server/src/host.ts` (một Node server). Phase 2–5 chạy Hono + Express legacy song song; Phase 7 gỡ Express, Hono giữ toàn bộ (dep `express` đã bỏ).
- **Còn nợ**: cập nhật `Dockerfile`/`nginx.conf`/`docker-compose*.yml`/`deploy.sh` trỏ `apps/web`/pnpm; cập nhật `CLAUDE.md`+`README.md` (còn mô tả layout cũ); `@mera/db` theo `docs/data-model.md`; refactor frontend `src/components|services|pages` → `src/modules/<cap>` (Phase 5).
