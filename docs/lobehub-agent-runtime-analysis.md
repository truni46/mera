# Phân tích LobeHub — agent-runtime & observability

> Nguồn: `lobehub/lobehub` @ `canary` (`a432ad998721b635385e1e55224f37fd87a8707f`, 2026-12-16).
> Phạm vi đọc: `packages/agent-runtime`, `packages/observability-otel`,
> `packages/llm-generation-tracing`, `packages/agent-tracing` và các adapter server
> `apps/server/src/modules/AgentRuntime/` + `apps/server/src/services/agentRuntime/`.
> Mục đích: chốt cách LobeHub tách runtime / transport / observability để Mera
> triển khai tiếp `@mera/agent-runtime` và observability mà không trộn trách nhiệm.

## 1. Bức tranh package

| Package LobeHub                                   | Vai trò                                                                                                                     | Có phụ thuộc OTel?                                                                            |
| ------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------- |
| `@lobechat/agent-runtime`                         | Engine + giao thức instruction + Agent interface + transport ports + executor thuần                                         | **Không** (`package.json` chỉ có context-engine, types, ajv, es-toolkit, p-map, partial-json) |
| `@lobechat/observability-otel`                    | OTel SDK register (traces + metrics OTLP HTTP), API re-export, gen-ai semconv, attribute builder + tracer cho agent-runtime | Có (đây là package duy nhất biết OTel)                                                        |
| `@lobechat/llm-generation-tracing`                | Lưu full prompt/input/output/raw_output/system_prompt vào blob + summary row cho vài scenario `generateObject`              | Không (tracing nội bộ, **chứa content**)                                                      |
| `@lobechat/agent-tracing`                         | Snapshot/trajectory offline cho CLI inspect/replay/context-lint                                                             | Không (công cụ debug, **chứa snapshot đầy đủ**)                                               |
| `apps/server/...AgentRuntime` + `...agentRuntime` | Host thật: DB/Redis/lock/queue/hooks + adapter transport + gắn OTel span                                                    | Có (instrumentation nằm ở đây)                                                                |

Điểm quan trọng nhất: **runtime lõi không import OTel**. Nó chỉ mở các seam
transport; server là nơi gắn span/metric. Vì vậy cùng một runtime chạy được ở
server, browser, device mà không kéo SDK observability vào client.

## 2. Kiến trúc ba lớp

```text
Agent (brain, stateless)
  runner(context, state) -> AgentInstruction | AgentInstruction[]
  (GeneralChatAgent, GraphAgent, …)
        │
        ▼
AgentRuntime (engine)
  step(state, context) -> { events, newState, nextContext }
  chạy instruction qua executor: built-in hoặc host-bound
        │
        ▼
AgentRuntimeHost (ports / IO)
  operation + lifecycle + transports:
    llm, context, messages, tools, stream, blob,
    compression, subAgent, operationStore
        │
        ▼
Server / Client adapter
  DB, Redis, queue, model-runtime, tool execution, OTel spans
```

### 2.1 `Agent` — bộ não thuần, không state

`types/instruction.ts` định nghĩa `Agent { runner(context, state), modelRuntime?,
tools?, calculateUsage?, calculateCost?, executors? }`. `runner` nhận
`AgentRuntimeContext` (phase + payload + session + stepContext) và trả về một
hoặc nhiều instruction. Agent không tự gọi DB/transport; nó chỉ quyết định bước
kế tiếp.

`GeneralChatAgent` là brain mặc định:

- `init` / `user_input` → `call_llm` (kèm tools, compression budget, attachment
  preview).
- `llm_result` → nếu có tool call: lọc allow-list, chặn empty-args / over-budget,
  phân loại tool cần human approval; trả instruction `call_tool` /
  `call_tools_batch` / `resolve_blocked_tools` / `request_human_approve`; nếu
  không có tool call → `finish`.
- `tool_result` / `tools_batch_result` → quay lại `call_llm`.
- `interrupted` → `resolve_aborted_tools` hoặc `finish`.
- Có feedback loop cho tool name không resolve được (giới hạn 2 lần liên tiếp),
  force-finish khi chạm max steps/time limit, và dynamic intervention audit.

### 2.2 `AgentRuntime` — engine thực thi instruction

`core/runtime.ts` (~1.156 dòng):

- Nhận `agent` + `config { executors?, getOperation?, operationId? }`.
- Executor ưu tiên: `agent.executors` > `config.executors` > built-in.
- Mỗi `step()` clone state, tăng `stepCount`, kiểm tra `maxSteps`/`timeLimit`,
  lấy instruction từ `agent.runner`, normalize, chạy **tuần tự** trong step,
  gom `events`, cập nhật state/usage/cost, dừng nếu state bị block
  (`waiting_for_human`, `waiting_for_async_tool`, `interrupted`).
- Error path vẫn giữ progress đã làm (`latestState`) và ghi nhận số LLM attempt
  đã thực sự xảy ra (`getLlmAttemptCount`).
- `nextContext` chỉ trả khi state không bị block; đây là tín hiệu để loop ngoài
  dừng hoặc tiếp tục.
- Built-in executor gồm `call_llm`, `call_tool`, `finish`,
  `request_human_approve|prompt|select`, `resolve_blocked_tools` và fallback
  `executeToolsBatch`.

`loop/index.ts` (`runAgentLoop`) là vòng lặp dùng chung giữa các host:

- Host truyền `step` (server step = claim lock + persist + hooks + trace; client
  step = gọi `runtime.step` trực tiếp).
- Loop chỉ sở hữu **điều kiện dừng** và context kế tiếp. Stop reason:
  `done`, `error`, `interrupted`, `parked`, `cost_limit`, `max_steps`,
  `no_next_context`.
- Nhờ vậy server/browser/device không tự viết lại logic “khi nào dừng” khác nhau.

### 2.3 Giao thức instruction / event / state

Instruction types trong `types/instruction.ts`:

- LLM: `call_llm`
- Tool: `call_tool`, `call_tools_batch`, `resolve_blocked_tools`,
  `resolve_aborted_tools`
- Context: `compress_context`
- Sub-agent: `exec_sub_agent`, `exec_sub_agents`
- Human: `request_human_approve`, `request_human_prompt`,
  `request_human_select`
- Kết thúc: `finish`

Event types trong `types/event.ts`:

- `init`, `llm_start`, `llm_stream`, `llm_result`, `stream_retry`
- `tool_pending`, `tool_result`
- `human_approve_required`, `human_prompt_required`, `human_select_required`
- `interrupted`, `resumed`
- `compression_complete`, `compression_error`
- `done`, `error`

State (`types/state.ts`) là plain serializable object, gồm `origin` (agent,
topic, thread, lineage cha/con, principal/policy/plan/host), `messages`,
`usage`, `cost`, `modelRuntimeConfig`, `pendingToolsCalling`, các status
`waiting_for_human` / `waiting_for_async_tool` / `interrupted`. State sống ở
host (server lưu DB/Redis), không nằm trong package runtime.

## 3. Transport ports — ranh giới IO

`AgentRuntimeHost` (`transport/host.ts`):

```ts
interface AgentRuntimeHost {
  lifecycle?: LifecycleSink;
  operation: RuntimeOperationContext;
  transports: RuntimeTransports;
}
```

`RuntimeTransports` gồm các port optional (chỉ executor cần mới assert):

| Port             | Vai trò chính                                                                 |
| ---------------- | ----------------------------------------------------------------------------- |
| `llm`            | `runAttempt`, `retryPolicy`, `createTrace`, `stream`, `streamWithContext`     |
| `context`        | `build()` dựng request cuối cùng (messages/tools/model params/context replay) |
| `messages`       | tìm/tạo/update message, commit context replay snapshot, query UI messages     |
| `tools`          | `run(call, context)`, retry policy, beforeToolCall, cost/hook                 |
| `stream`         | publish chunk/event/error ra ngoài (SSE/Redis/UI)                             |
| `blob`           | lưu payload lớn (attachment preview, ảnh…)                                    |
| `compression`    | model phụ cho cold compression, transport riêng                               |
| `subAgent`       | dispatch sub-agent qua operation riêng                                        |
| `operationStore` | đọc/ghi state operation để guard interrupt/resume                             |

Nhờ port này, package `agent-runtime` không import `@lobechat/model-runtime`,
DB, Redis hay HTTP. Server adapter (`ServerLLMTransport`, `ServerToolTransport`,
`ServerMessageTransport`, …) mới là nơi nối vào hạ tầng thật.

## 4. Luồng một turn trên server

1. `AgentRuntimeService.executeStep` tạo OTel span `invoke_agent`, rồi gọi
   `runtime.step(state, context)` qua `createAgentRuntime` (với executor từ
   `createAgentRuntimeExecutors(buildHost(ctx))`).
2. `call_llm` executor:
   - tìm/tạo assistant message (idempotency key theo
     `operationId:stepIndex:instructionIndex`);
   - `contextBuilder.build()` dựng request cuối (system/memory/knowledge,
     history compression, tool schema, replay snapshot…);
   - kiểm tra compression budget **sau khi build**; nếu cần thì trả
     `nextContext.phase = 'compression_required'` để host chạy
     `compress_context` (warm-prefix dùng lại đúng prefix cache, hoặc cold dùng
     model rẻ/model chính);
   - publish `stream_start`, gọi `llm.createTrace(input)` nếu host hỗ trợ;
   - retry loop: `runAttempt` → classify error → retry/backoff hoặc persist
     partial/error → finalize assistant message + tool calls;
   - đóng trace trong `finally`.
3. `llm_result`: `GeneralChatAgent.runner` quyết định instruction tiếp theo;
   runtime chạy tiếp các instruction trong cùng step (tool batch, blocked tools,
   human approval…).
4. `call_tool` / `call_tools_batch`:
   - plan batch lane: call `ordered` hoặc todo mutation chạy tuần tự; call cùng
     resource (`serializeBy`) chung lane; còn lại song song;
   - dispatch + retry + race abort; trả `ToolRunResult` và persist tool message;
   - cập nhật usage/cost; có thể park sang `waiting_for_async_tool` nếu tool
     deferred (client/device/sub-agent).
5. `AgentRuntimeService` lưu step, publish event, ghi operation trace nội bộ,
   ghi usage lên span, rồi quyết định step kế tiếp/queue/resume.

## 5. Các cơ chế đáng học

- **Agent / Runtime / Host tách độc lập**: brain quyết định, engine thực thi
  instruction, host sở hữu IO và persistence. Mera hiện đang gộp ReAct loop vào
  LangGraph server; tách theo hướng này giúp test runtime không cần DB/LLM thật,
  và cho phép instrumentation nằm ở host.
- **Instruction protocol rõ ràng**: mọi hành động (LLM, tool, compress,
  sub-agent, human) là dữ liệu serialize được; event stream cũng là dữ liệu.
- **Context build là transport**: runtime không tự ghép prompt. `context.build()`
  trả cả `contextAccounting` để quyết định compression trước khi gọi model.
- **Context replay snapshot**: lưu snapshot request đã gửi để lần sau rebuild
  byte-identical (cache hit), đồng thời tách payload nặng khỏi state/Redis.
- **Retry policy thuộc transport**: classify error + max attempts + retry budget
  - waitForRetry nằm ở adapter; executor lõi chỉ điều phối loop và trace.
- **Human-in-the-loop & async park**: state có status rõ ràng; mọi pause đều đi
  qua instruction/transport để resume được.
- **Guardrail phong phú**: security blacklist audit, allow-list tool, empty-args
  reject, repeat guard, tool-call budget, unresolved-tool feedback, force-finish
  khi max steps/time limit, cost limit.

## 6. Observability trong LobeHub

### 6.1 Seam trong package runtime

`LLMTransport` có:

```ts
createTrace?: (input: LLMTraceInput) => LLMTrace;
interface LLMTrace {
  run: <T>(task: () => Promise<T>) => Promise<T>;
  onFirstChunk: () => void;
  recordResult?: (output: LLMAttemptOutput) => Promise<void> | void;
  close: (error?: unknown) => Promise<void> | void;
}
```

`call_llm` executor gọi `createTrace` một lần cho cả cụm retry attempts; mỗi
attempt chạy trong `trace.run(...)`; `onFirstChunk` được truyền xuống
`runAttempt`; `recordResult` gọi sau khi finalize; `close` gọi trong `finally`.
Input có `assistantMessageId`, `conversationId` (`state.origin.topicId`),
`model`, `provider`, và `context` (built output). **Lưu ý:** LobeHub truyền cả
`context` vào trace input, nhưng adapter server hiện chỉ dùng metadata để set
span; Mera tuyệt đối không được ghi `context`/messages.

### 6.2 Span/metric phía server

| Vị trí                                     | Span / metric                                         | Thuộc tính thực tế                                                                                                                                                                                                                                                                                                      |
| ------------------------------------------ | ----------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `AgentRuntimeService/executeStep`          | `invoke_agent` (INTERNAL), active context bao cả step | `operationId`, `stepIndex`; sau khi load state thêm `agent.id/name/description`, `conversationId` (`topicId`), `provider`, `requestModel`; cuối step set token input/output, `stepCount`, completion reason. Mỗi lần `executeStep` là một span (không phải một span cho cả operation nhiều step)                        |
| `ServerLLMTransport` → `ServerLLMTrace`    | `chat <model>` (CLIENT)                               | `provider`, `requestModel`, `stream`, `maxTokens`, `temperature`, `topP`, `conversationId`, `operationId`, `stepIndex`; response: token input/output, cache-read, reasoning, finish reasons, TTFT (ms → seconds). Error: `recordException` + status message (chứa raw message — **khác policy metadata-only của Mera**) |
| `ServerToolTransport.run`                  | `execute_tool <toolName>` (INTERNAL)                  | `toolName`, `toolType=function`, `toolSource`, `toolCallId`, `operationId`, `stepIndex`; result: `success`, `attempts`. Builder có sẵn field `gen_ai.tool.call.arguments` / `result` nhưng call site hiện **không truyền** args/result. Error cũng `recordException` + raw message                                      |
| `serverCallLlmContextBuilder`              | `context_engineering` (active span)                   | số message, token usage, window ratio, knowledge/memory injected, system role length, tool count, has images; message count set sau `messagesEngine`                                                                                                                                                                    |
| `observability-otel/modules/agent-runtime` | metric `agent_runtime_async_tool_resume_total`        | đếm resume attempt của parent async tool theo outcome                                                                                                                                                                                                                                                                   |

### 6.3 Những phần content-bearing không dùng cho Mera

- `llm-generation-tracing`: lưu `system_prompt`, `input`, `output`, `raw_output`,
  `schema`, `prompt_hash`, scenario/promptVersion vào blob + DB summary. Đây là
  công cụ eval/debug scenario `generateObject`, **không phải** metadata-only.
- `agent-tracing`: snapshot/trajectory đầy đủ cho CLI replay/context-lint.
- `OperationTraceRecorder`: trace nội bộ từng step (gồm context-engine
  input/output, state, events) để debug vận hành; nằm ngoài OTel.
- `observability-otel/src/modules/agent-runtime/attributes.ts` khai báo cả
  `ATTR_GEN_AI_TOOL_CALL_ARGUMENTS` và `ATTR_GEN_AI_TOOL_CALL_RESULT`; dù call
  site hiện bỏ trống, Mera **không** nên copy các field này vào semconv/helper
  công khai để tránh vô tình bật content capture sau này.

### 6.4 OTel package của LobeHub

`@lobechat/observability-otel` chỉ làm traces + metrics (OTLP HTTP), dùng
`NodeSDK` + auto-instrumentations-node + `HttpInstrumentation` +
`PgInstrumentation`, resource detector/attributes cho Vercel/build/env, sampler
và histogram view. Package **không** có logs exporter; logging là lớp riêng.
Mera đã gộp traces/metrics/logs vào `@mera/observability` + pino bridge, nên
không cần copy cấu trúc SDK; chỉ nên học cách tách **seam trace** khỏi runtime
lõi và cách đặt tên/attribute theo gen-ai semconv.

## 7. Đối chiếu với Mera hiện tại

| Điểm                           | LobeHub                                                                                             | Mera hiện tại                                                                                                                       |
| ------------------------------ | --------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------- |
| Agent brain                    | `Agent.runner` stateless + `GeneralChatAgent`/`GraphAgent`                                          | LangGraph StateGraph trong `apps/server/src/modules/agent-runtime/graph.ts`                                                         |
| Engine                         | `AgentRuntime` + instruction/event/state + `runAgentLoop`                                           | LangGraph tự điều phối, chưa có package runtime thật (`@mera/agent-runtime` stub)                                                   |
| IO boundary                    | `AgentRuntimeHost` + 10 transport ports, package không biết DB/HTTP                                 | `@mera/agent-runtime` chưa có; các phụ thuộc nằm thẳng trong module server                                                          |
| Model runtime                  | `@lobechat/model-runtime` qua `LLMTransport` adapter                                                | Chat vẫn đi LangChain `ChatOpenAI`; `@mera/model-runtime` mới có core/providers, chưa nối chat                                      |
| Observation seam               | `LLMTrace` do `LLMTransport.createTrace` cấp; tool span ở tool transport; outer span ở host service | `LangChainTelemetryHandler` callback + `startAgentSpan`/`withToolSpan`/`startLlmSpan` gọi trực tiếp trong module server             |
| Context nesting                | `executeStep` bọc `context.with(invokeAgentCtx)` quanh cả step                                      | `runAgent` có `context.with`; `streamAgent` chưa bọc `graph.stream` trong active context (handler/tool nhận parentContext thủ công) |
| Error privacy                  | recordException + raw message trong span status                                                     | chỉ `error.type`, không raw exception/message (theo policy metadata-only)                                                           |
| Multi-host                     | Server/browser/device cùng runtime, host khác nhau                                                  | Chỉ server; chưa cần browser/device                                                                                                 |
| Sub-agent / human / async park | Có đầy đủ instruction + status + resume                                                             | Chưa có; graph ReAct đơn giản                                                                                                       |

## 8. Hàm ý trước khi làm tiếp observability

1. **Giữ instrumentation ở host/adapter, không nhúng vào runtime lõi.** Khi tách
   `@mera/agent-runtime`, để package chỉ export transport/executor thuần và một
   seam kiểu `createTrace`/lifecycle event (hoặc server tự bọc executor bằng
   `startLlmSpan`/`withToolSpan`). Không thêm `@opentelemetry/api` vào package
   runtime nếu chưa thật cần.
2. **Chốt span scope trước khi migrate.** Với runtime nhiều step/park/resume,
   LobeHub tạo `invoke_agent` **per step**; Mera hiện tạo per agent turn. Nếu
   Mera một turn vẫn là một invocation (`runAgent`/`streamAgent`), giữ per turn
   và thêm attribute `stepCount`; nếu sau này queue/resume từng step, cần quyết
   cách nối trace giữa các invocation (traceparent persist trong state/DB).
3. **Bọc active context cho toàn bộ stream và execute.** Học `executeStep` của
   LobeHub: mọi call site trong agent (LLM, tool, DB, HTTP) phải chạy trong
   `context.with(spanContext, …)`, kể cả `streamAgent` đang yield async. Hiện
   `streamAgent` chỉ truyền `parentContext` thủ công cho LLM/tool nên DB/HTTP
   span bên trong có thể mất cha.
4. **Không copy các field content-bearing.** Giữ nguyên danh sách loại trừ của
   Mera: không `argumentsJson`, `resultJson`, `context`, prompt/completion,
   raw error message/stack, SQL, headers. Nếu cần tool description/name cho
   debugging, chỉ dùng tên tool/type/source/success/attempts.
5. **Giữ Langfuse là OTLP backend, không SDK.** LobeHub có thêm các kho
   content-bearing (`llm-generation-tracing`, `OperationTraceRecorder`); Mera
   chủ động không dùng chúng trong phase metadata-only.
6. **Thiết kế trước khi migrate chat:** cần chốt `@mera/agent-runtime` có
   instruction/transport host tương tự LobeHub hay không, cách `@mera/model-runtime`
   nối vào `LLMTransport` (kèm `createTrace`/`LLMTrace`), và cách bảo toàn
   context của span khi stream SSE. Đây là các quyết định ảnh hưởng trực tiếp
   đến việc instrument `model-runtime` và agent sau này.

## 9. File tham khảo chính

- `packages/agent-runtime/src/core/runtime.ts` — engine `AgentRuntime`.
- `packages/agent-runtime/src/loop/index.ts` — `runAgentLoop` + stop reasons.
- `packages/agent-runtime/src/agents/GeneralChatAgent.ts` — brain mặc định.
- `packages/agent-runtime/src/types/{instruction,event,state,usage,hooks}.ts`.
- `packages/agent-runtime/src/transport/{host,llm,tool,message,stream,lifecycle}.ts`.
- `packages/agent-runtime/src/executors/{registry,callLlm,tool,compressContext,subAgent}.ts`.
- `packages/observability-otel/src/{node.ts,api.ts,gen-ai/semconv.ts}`.
- `packages/observability-otel/src/modules/agent-runtime/{attributes,semconv,index}.ts`.
- `apps/server/src/modules/AgentRuntime/adapters/ServerLLMTransport.ts`.
- `apps/server/src/modules/AgentRuntime/adapters/ServerToolTransport.ts`.
- `apps/server/src/modules/AgentRuntime/adapters/serverCallLlmContextBuilder.ts`.
- `apps/server/src/services/agentRuntime/AgentRuntimeService/executeStep/index.ts`.
