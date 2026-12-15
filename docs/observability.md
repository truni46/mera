# Observability (OTel + self-hosted Langfuse)

> Metadata-only. Prompts, completions, message contents, tool arguments/results,
> SQL text/params, request headers and API keys are **never** recorded. There is
> no opt-in switch for content capture.

## 1. Architecture

```text
apps/server  ──OTLP (HTTP)──▶  otel-collector  ──▶  Tempo       (traces: HTTP/tRPC/pg/LLM/agent/tool)
  │                                  │           ──▶  Langfuse   (LLM traces, OTLP)
  │                                  │           ──▶  Prometheus (metrics, remote write)
  │                                  │           ──▶  Loki       (logs, metadata-only)
  └── pino (stdout + OTel Logs bridge)             Grafana reads Prometheus/Tempo/Loki too
```

- Code lives in `@mera/observability` (`packages/observability`): SDK init, OTel API
  helpers, pino → OTel Logs bridge, HTTP/DB/LLM/agent/tool instrumentation.
- The app only knows `OTEL_EXPORTER_OTLP_ENDPOINT` and sends OTLP to the collector.
- Langfuse is only an **OTLP traces backend**; it does not use the Langfuse SDK,
  does not send prompt/completion, and has no feedback score. Langfuse credentials
  live in the collector's env, not in the app.
- Logs/metrics are **not** sent to Langfuse; they go to Loki/Prometheus.
- Disabled by default (`ENABLE_TELEMETRY=0`). Enable with `ENABLE_TELEMETRY=1`;
  traces, metrics, and logs have separate toggles.

## 2. Recorded data (metadata-only)

| Layer                         | Span / metric                                                   | Attributes (summary)                                                                                                                                                                                                                                                                             |
| ----------------------------- | --------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| HTTP Hono                     | `METHOD <route>` (SERVER), `http.server.request.duration`       | `http.request.method`, `url.path`, `http.route`, `http.response.status_code`, `mera.request.id`; tRPC adds `rpc.system=trpc`, `rpc.service`, `rpc.method`, `rpc.trpc.path`                                                                                                                   |
| PostgreSQL                    | `db.query <OP>` (CLIENT), `db.client.operation.duration`        | `db.system=postgresql`, `db.namespace`, `db.operation.name`; **no** `db.statement`/params                                                                                                                                                                                                    |
| LangChain LLM (current chat)  | `chat <model>` (CLIENT)                                         | `gen_ai.operation.name`, `gen_ai.provider.name`, `gen_ai.request.model`, `gen_ai.request.stream`, `gen_ai.conversation.id`, `langfuse.session.id`, `gen_ai.usage.*`, `gen_ai.response.finish_reasons`, `gen_ai.response.time_to_first_chunk`, `mera.llm.cost_usd`, `mera.llm.tokens_per_second` |
| Agent                         | `invoke_agent <agentId>` (INTERNAL), `mera.agent.turn.duration` | `gen_ai.operation.name`, `gen_ai.agent.id/name`, `gen_ai.conversation.id`, `langfuse.session.id`, model/provider, `mera.agent.steps`, `mera.agent.tool_calls`                                                                                                                                   |
| Tool                          | `execute_tool <name>` (INTERNAL), `mera.agent.tool.duration`    | `gen_ai.tool.name`, `gen_ai.tool.type`, `mera.tool.success`, `error.type`; **no** arguments/output                                                                                                                                                                                           |
| Logs                          | pino → OTel Logs (namespace `mera`)                             | `level` → severity, `msg` → body, sanitized fields, `trace_id`/`span_id` generated from the active span; the log mixin adds `trace_id`/`span_id` to stdout                                                                                                                                     |

LLM metrics (histogram):

- `gen_ai.client.operation.duration` (s, labels provider/model/operation/status)
- `gen_ai.client.token.usage` (tokens, labels provider/model/operation/token_type:
  `input`, `output`, `cache_read`, `reasoning`)
- `mera.llm.time_to_first_token` (s)
- `mera.llm.tokens_per_second` (token/s)
- `mera.llm.cost_usd` (USD; only when the model has USD pricing in the static card)

### What is stripped before leaving the process

- `sanitizeAttributes` in `packages/observability/src/logs.ts` drops these fields:
  `content`, `prompt(s)`, `completion(s)`, `message(s)`, `input`, `output`,
  `response`, `request`, `headers`, `body`, `html`, `text`, `url`, `email`,
  `args`, `arguments`, `toolArgs`, `result`, credential/secret/token/password/
  apiKey/authorization/cookie...; `err`/`error` only keeps `error.type`,
  `error.code`, and drops `message`/`stack`.
- LLM/tool spans have no prompt, completion, tool arguments/result, or raw error
  message; HTTP/DB spans have no body, SQL, or bind values.
- The existing HTTP logger stdout keeps its previous behavior (for example, the
  sign-up mail log in dev); OTel Loki only receives the sanitized version per the
  policy above.

## 3. Env configuration

In `@mera/config` (`env.observability`):

| Variable                              | Default                 | Meaning                                                                     |
| ------------------------------------- | ----------------------- | --------------------------------------------------------------------------- |
| `ENABLE_TELEMETRY`                    | `false`                 | Master switch; `1` to enable                                                |
| `OTEL_SERVICE_NAME`                   | `mera-server`           | `service.name`                                                              |
| `OTEL_SERVICE_VERSION`                | `1.0.0`                 | `service.version`                                                           |
| `OTEL_EXPORTER_OTLP_ENDPOINT`         | `http://localhost:4318` | OTLP HTTP base; the compose overlay overrides it to `http://otel-collector:4318` |
| `OTEL_EXPORTER_OTLP_TRACES_ENDPOINT`  | empty                   | Separate URL for traces (defaults to base + `/v1/traces`)                   |
| `OTEL_EXPORTER_OTLP_METRICS_ENDPOINT` | empty                   | Separate URL for metrics                                                    |
| `OTEL_EXPORTER_OTLP_LOGS_ENDPOINT`    | empty                   | Separate URL for logs                                                       |
| `OTEL_EXPORTER_OTLP_HEADERS`          | empty                   | `key=value,key2=value2` (never logged)                                      |
| `OTEL_TRACES_SAMPLE_RATE`             | `1`                     | 0..1, `ParentBasedSampler(TraceIdRatioBasedSampler)`                        |
| `OTEL_TRACES_ENABLED`                 | `true`                  | Disable traces separately when telemetry is enabled                         |
| `OTEL_METRICS_ENABLED`                | `true`                  | Disable metrics separately                                                  |
| `OTEL_LOGS_ENABLED`                   | `true`                  | Disable OTel logs separately                                                |

Initialization happens in `apps/server/src/main.ts` before loading the host: it attaches providers to the
logger (`setLogSink` + `setTraceContextProvider`), and flushes the SDK on shutdown when
`SIGTERM`/`SIGINT` arrives. `@mera/config` does not import observability; it only has hooks.

## 4. Running the self-hosted stack

```bash
docker compose -f docker-compose.yml -f docker-compose.observability.yml up -d --build
```

- Additional services: `otel-collector`, `prometheus`, `tempo`, `loki`, `grafana`,
  `langfuse-web`, `langfuse-worker`, `langfuse-postgres`, `langfuse-clickhouse`,
  `langfuse-redis`, `langfuse-minio`.
- URLs (bound to localhost): Grafana `http://localhost:3002` (admin /
  `${GRAFANA_ADMIN_PASSWORD}`), Prometheus `http://localhost:9090`, Tempo
  `http://localhost:3200`, Loki `http://localhost:3100`, Langfuse
  `http://localhost:3000`, OTLP collector `localhost:4317/4318`.
- Collector fan-out: traces → Tempo + Langfuse OTLP; metrics → Prometheus remote
  write; logs → Loki.
- Langfuse v4 self-host needs Postgres + ClickHouse + Redis + MinIO; the stack is fairly
  heavy (upstream recommends ~4 core / 16 GiB RAM for the VM). You can drop the Langfuse
  services if you only need Grafana/Prometheus/Tempo/Loki.
- **Change all default passwords/keys** before exposing anything beyond localhost. The
  `LANGFUSE_*`/`GRAFANA_*` variables are in `.env.example`; Langfuse init keys
  must match the collector's `LANGFUSE_OTLP_AUTH_HEADER` + `LANGFUSE_PROJECT_ID`.
- `LANGFUSE_INIT_*` is only used the first time when the volume is empty to create the org/project/
  key/user. Langfuse receives traces via `/api/public/otel` (HTTP/protobuf or
  JSON; not gRPC) with headers `Authorization`, `langfuse-project-id`,
  `x-langfuse-ingestion-version: 4`. The project ID can be read from `LANGFUSE_PROJECT_ID`;
  if you change the key in the UI, you must update the collector env again.
- Host dev mode (server runs `pnpm dev:all`, stack runs in Docker): set
  `ENABLE_TELEMETRY=1`, `OTEL_EXPORTER_OTLP_ENDPOINT=http://localhost:4318` in
  `.env`; run the observability services separately via the compose overlay.
- `Tempo`/`Loki`/`Prometheus` retain data in volumes; Loki retention is 7 days,
  Prometheus 15 days, Tempo block retention 168h. Adjust as needed.

### PromQL example after enabling

Prometheus metric names are normalized by the collector remote-write from dots to underscores;
check the exact names in Grafana Explore. Key metrics:
`http_server_request_duration_seconds_*`,
`gen_ai_client_operation_duration_seconds_*`,
`gen_ai_client_token_usage_*`, `mera_llm_time_to_first_token_seconds_*`,
`mera_llm_cost_usd_*`, `db_client_operation_duration_seconds_*`.

## 5. What Langfuse displays

- Spans `invoke_agent`, `chat <model>`, `execute_tool` with token usage, cache
  read, reasoning tokens, TTFT, tok/s, cost (if available), finish reason, errors
  (`error.type`), session = `conversationId` (`langfuse.session.id` +
  `gen_ai.conversation.id`).
- **No** prompt/completion/tool arguments/output to view or eval.
- No feedback score/copy/regenerate is sent; if needed later, a separate controlled
  API/score must be added.

## 6. Current limitations / next steps

- Analysis of the LobeHub agent-runtime + how OTel attaches at the host/transport before
  migrating: `docs/lobehub-agent-runtime-analysis.md`.
- The actual chat/agent still runs LangChain `ChatOpenAI` in
  `apps/server/src/modules/agent-runtime/graph.ts`; LLM spans come from the callback
  handler in `apps/server/src/modules/agent-runtime/telemetry.ts`. When migrating
  to `@mera/model-runtime`/`@mera/agent-runtime`, reuse
  `startLlmSpan`/`startAgentSpan`/`withToolSpan` from the package.
- `@mera/model-runtime` chat/generateObject is not wired into chat yet, so it has no trace;
  `listModels` is not instrumented either (will be added via a helper). Embeddings
  are currently a temporary integration in the server and are not instrumented.
- `@mera/agent-runtime` is still a stub; agent/tool instrumentation currently lives in
  the server module.
- HTTP spans for SSE (`/webapi/chat/completions`, `/webapi/agents/:id/stream`)
  end when the response header/body is returned; the inner agent/LLM spans are what fully
  reflect stream duration + TTFT.
- There is no usage ledger/billing/user UI and nothing is written to the DB; cost is only
  best-effort from the static pricing card (USD) when available.
- No client-side browser/web instrumentation.

## 7. Testing

```bash
pnpm --filter @mera/observability typecheck
pnpm --filter @mera/observability test
pnpm --filter @mera/server typecheck
pnpm --filter @mera/server test
pnpm --filter @mera/config typecheck
```
