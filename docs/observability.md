# Observability (OTel + self-hosted Langfuse)

> Metadata-only. Prompts, completions, message contents, tool arguments/results,
> SQL text/params, request headers and API keys are **never** recorded. There is
> no opt-in switch for content capture.

## 1. Kiến trúc

```text
apps/server  ──OTLP (HTTP)──▶  otel-collector  ──▶  Tempo       (traces: HTTP/tRPC/pg/LLM/agent/tool)
  │                                  │           ──▶  Langfuse   (LLM traces, OTLP)
  │                                  │           ──▶  Prometheus (metrics, remote write)
  │                                  │           ──▶  Loki       (logs, metadata-only)
  └── pino (stdout + OTel Logs bridge)             Grafana đọc cả Prometheus/Tempo/Loki
```

- Code nằm ở `@mera/observability` (`packages/observability`): SDK init, OTel API
  helpers, pino → OTel Logs bridge, HTTP/DB/LLM/agent/tool instrumentation.
- App chỉ biết `OTEL_EXPORTER_OTLP_ENDPOINT` và gửi OTLP tới collector.
- Langfuse chỉ là **OTLP traces backend**; không dùng Langfuse SDK, không gửi
  prompt/completion, không có feedback score. Credential Langfuse nằm trong env
  của collector, không nằm trong app.
- Logs/metrics **không** gửi vào Langfuse; chúng đi Loki/Prometheus.
- Mặc định **tắt** (`ENABLE_TELEMETRY=0`). Bật bằng `ENABLE_TELEMETRY=1`; traces,
  metrics, logs có toggle riêng.

## 2. Dữ liệu được ghi (metadata-only)

| Lớp                           | Span / metric                                                   | Thuộc tính (tóm tắt)                                                                                                                                                                                                                                                                            |
| ----------------------------- | --------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| HTTP Hono                     | `METHOD <route>` (SERVER), `http.server.request.duration`       | `http.request.method`, `url.path`, `http.route`, `http.response.status_code`, `mera.request.id`; tRPC có thêm `rpc.system=trpc`, `rpc.service`, `rpc.method`, `rpc.trpc.path`                                                                                                                   |
| PostgreSQL                    | `db.query <OP>` (CLIENT), `db.client.operation.duration`        | `db.system=postgresql`, `db.namespace`, `db.operation.name`; **không** `db.statement`/params                                                                                                                                                                                                    |
| LangChain LLM (chat hiện tại) | `chat <model>` (CLIENT)                                         | `gen_ai.operation.name`, `gen_ai.provider.name`, `gen_ai.request.model`, `gen_ai.request.stream`, `gen_ai.conversation.id`, `langfuse.session.id`, `gen_ai.usage.*`, `gen_ai.response.finish_reasons`, `gen_ai.response.time_to_first_chunk`, `mera.llm.cost_usd`, `mera.llm.tokens_per_second` |
| Agent                         | `invoke_agent <agentId>` (INTERNAL), `mera.agent.turn.duration` | `gen_ai.operation.name`, `gen_ai.agent.id/name`, `gen_ai.conversation.id`, `langfuse.session.id`, model/provider, `mera.agent.steps`, `mera.agent.tool_calls`                                                                                                                                   |
| Tool                          | `execute_tool <name>` (INTERNAL), `mera.agent.tool.duration`    | `gen_ai.tool.name`, `gen_ai.tool.type`, `mera.tool.success`, `error.type`; **không** arguments/output                                                                                                                                                                                           |
| Logs                          | pino → OTel Logs (namespace `mera`)                             | `level` → severity, `msg` → body, fields đã sanitize, `trace_id`/`span_id` sinh từ span active; log mixin thêm `trace_id`/`span_id` vào stdout                                                                                                                                                  |

LLM metrics (histogram):

- `gen_ai.client.operation.duration` (s, labels provider/model/operation/status)
- `gen_ai.client.token.usage` (token, labels provider/model/operation/token_type:
  `input`, `output`, `cache_read`, `reasoning`)
- `mera.llm.time_to_first_token` (s)
- `mera.llm.tokens_per_second` (token/s)
- `mera.llm.cost_usd` (USD; chỉ khi model có pricing USD trong card tĩnh)

### Những gì bị loại bỏ trước khi rời tiến trình

- `sanitizeAttributes` trong `packages/observability/src/logs.ts` bỏ các field:
  `content`, `prompt(s)`, `completion(s)`, `message(s)`, `input`, `output`,
  `response`, `request`, `headers`, `body`, `html`, `text`, `url`, `email`,
  `args`, `arguments`, `toolArgs`, `result`, credential/secret/token/password/
  apiKey/authorization/cookie...; `err`/`error` chỉ giữ `error.type`,
  `error.code`, không giữ `message`/`stack`.
- LLM/tool spans không có prompt, completion, tool arguments/result, raw error
  message; HTTP/DB spans không có body, SQL, bind values.
- HTTP logger stdout hiện có vẫn giữ nguyên hành vi cũ (ví dụ log đăng ký mail
  ở dev); OTel Loki chỉ nhận bản đã sanitize theo policy trên.

## 3. Cấu hình env

Trong `@mera/config` (`env.observability`):

| Biến                                  | Mặc định                | Ý nghĩa                                                                     |
| ------------------------------------- | ----------------------- | --------------------------------------------------------------------------- |
| `ENABLE_TELEMETRY`                    | `false`                 | Công tắc tổng; `1` để bật                                                   |
| `OTEL_SERVICE_NAME`                   | `mera-server`           | `service.name`                                                              |
| `OTEL_SERVICE_VERSION`                | `1.0.0`                 | `service.version`                                                           |
| `OTEL_EXPORTER_OTLP_ENDPOINT`         | `http://localhost:4318` | Base OTLP HTTP; compose overlay override thành `http://otel-collector:4318` |
| `OTEL_EXPORTER_OTLP_TRACES_ENDPOINT`  | rỗng                    | URL riêng cho traces (mặc định base + `/v1/traces`)                         |
| `OTEL_EXPORTER_OTLP_METRICS_ENDPOINT` | rỗng                    | URL riêng cho metrics                                                       |
| `OTEL_EXPORTER_OTLP_LOGS_ENDPOINT`    | rỗng                    | URL riêng cho logs                                                          |
| `OTEL_EXPORTER_OTLP_HEADERS`          | rỗng                    | `key=value,key2=value2` (không bao giờ log)                                 |
| `OTEL_TRACES_SAMPLE_RATE`             | `1`                     | 0..1, `ParentBasedSampler(TraceIdRatioBasedSampler)`                        |
| `OTEL_TRACES_ENABLED`                 | `true`                  | Tắt riêng traces khi telemetry bật                                          |
| `OTEL_METRICS_ENABLED`                | `true`                  | Tắt riêng metrics                                                           |
| `OTEL_LOGS_ENABLED`                   | `true`                  | Tắt riêng OTel logs                                                         |

Khởi tạo trong `apps/server/src/main.ts` trước khi load host: gắn provider cho
logger (`setLogSink` + `setTraceContextProvider`), và shutdown flush SDK khi
`SIGTERM`/`SIGINT`. `@mera/config` không import observability; nó chỉ có hook.

## 4. Chạy stack self-host

```bash
docker compose -f docker-compose.yml -f docker-compose.observability.yml up -d --build
```

- Services thêm: `otel-collector`, `prometheus`, `tempo`, `loki`, `grafana`,
  `langfuse-web`, `langfuse-worker`, `langfuse-postgres`, `langfuse-clickhouse`,
  `langfuse-redis`, `langfuse-minio`.
- URL (bind localhost): Grafana `http://localhost:3002` (admin /
  `${GRAFANA_ADMIN_PASSWORD}`), Prometheus `http://localhost:9090`, Tempo
  `http://localhost:3200`, Loki `http://localhost:3100`, Langfuse
  `http://localhost:3000`, OTLP collector `localhost:4317/4318`.
- Collector fan-out: traces → Tempo + Langfuse OTLP; metrics → Prometheus remote
  write; logs → Loki.
- Langfuse v4 self-host cần Postgres + ClickHouse + Redis + MinIO; stack khá
  nặng (upstream khuyến nghị ~4 core / 16 GiB RAM cho VM). Có thể bỏ Langfuse
  services nếu chỉ cần Grafana/Prometheus/Tempo/Loki.
- **Đổi toàn bộ mật khẩu/key mặc định** trước khi mở ra ngoài localhost. Các
  biến `LANGFUSE_*`/`GRAFANA_*` nằm trong `.env.example`; key init của Langfuse
  phải khớp `LANGFUSE_OTLP_AUTH_HEADER` + `LANGFUSE_PROJECT_ID` của collector.
- `LANGFUSE_INIT_*` chỉ dùng lần đầu khi volume còn trống để tạo org/project/
  key/user. Langfuse nhận traces qua `/api/public/otel` (HTTP/protobuf hoặc
  JSON; không gRPC) với header `Authorization`, `langfuse-project-id`,
  `x-langfuse-ingestion-version: 4`. Project ID có thể lấy từ `LANGFUSE_PROJECT_ID`;
  nếu đổi key trong UI phải cập nhật lại env collector.
- Chế độ dev host (server chạy `pnpm dev:all`, stack chạy Docker): đặt
  `ENABLE_TELEMETRY=1`, `OTEL_EXPORTER_OTLP_ENDPOINT=http://localhost:4318` trong
  `.env`; chạy riêng các service observability bằng compose overlay.
- `Tempo`/`Loki`/`Prometheus` giữ dữ liệu trong volume; Loki retention 7 ngày,
  Prometheus 15 ngày, Tempo block retention 168h. Chỉnh theo nhu cầu.

### Ví dụ PromQL sau khi bật

Tên metric Prometheus do collector remote-write chuẩn hoá dấu chấm thành gạch
dưới; kiểm tra tên chính xác trong Grafana Explore. Các metric chính:
`http_server_request_duration_seconds_*`,
`gen_ai_client_operation_duration_seconds_*`,
`gen_ai_client_token_usage_*`, `mera_llm_time_to_first_token_seconds_*`,
`mera_llm_cost_usd_*`, `db_client_operation_duration_seconds_*`.

## 5. Langfuse hiển thị gì

- Spans `invoke_agent`, `chat <model>`, `execute_tool` với token usage, cache
  read, reasoning tokens, TTFT, tok/s, cost (nếu có), finish reason, lỗi
  (`error.type`), session = `conversationId` (`langfuse.session.id` +
  `gen_ai.conversation.id`).
- **Không** có prompt/completion/tool arguments/output để xem hoặc eval.
- Không gửi feedback score/copy/regenerate; nếu cần sau này phải thêm API/score
  riêng có kiểm soát.

## 6. Giới hạn hiện tại / hướng tiếp

- Phân tích LobeHub agent-runtime + cách gắn OTel ở host/transport trước khi
  migrate: `docs/lobehub-agent-runtime-analysis.md`.
- Chat/agent thực tế vẫn chạy LangChain `ChatOpenAI` trong
  `apps/server/src/modules/agent-runtime/graph.ts`; LLM spans lấy từ callback
  handler ở `apps/server/src/modules/agent-runtime/telemetry.ts`. Khi migrate
  sang `@mera/model-runtime`/`@mera/agent-runtime`, dùng lại
  `startLlmSpan`/`startAgentSpan`/`withToolSpan` trong package.
- `@mera/model-runtime` chat/generateObject chưa nối vào chat nên chưa có trace;
  `listModels` cũng chưa được instrument (sẽ bổ sung bằng helper). Embedding
  hiện là integration tạm ở server, chưa được instrument.
- `@mera/agent-runtime` hiện vẫn là stub; instrumentation agent/tool đang nằm ở
  module server.
- HTTP span cho SSE (`/webapi/chat/completions`, `/webapi/agents/:id/stream`)
  kết thúc khi response header/body được trả; span agent/LLM bên trong mới phản
  ánh đầy đủ thời gian stream + TTFT.
- Không có usage ledger/billing/UI người dùng và không ghi DB; cost chỉ là
  best-effort từ pricing card tĩnh (USD) khi có.
- Không instrument browser/web phía client.

## 7. Kiểm thử

```bash
pnpm --filter @mera/observability typecheck
pnpm --filter @mera/observability test
pnpm --filter @mera/server typecheck
pnpm --filter @mera/server test
pnpm --filter @mera/config typecheck
```
