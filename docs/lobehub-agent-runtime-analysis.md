# LobeHub analysis — agent-runtime & observability

> Source: `lobehub/lobehub` @ `canary` (`a432ad998721b635385e1e55224f37fd87a8707f`, 2026-12-16).
> Scope read: `packages/agent-runtime`, `packages/observability-otel`,
> `packages/llm-generation-tracing`, `packages/agent-tracing` and the server adapters
> `apps/server/src/modules/AgentRuntime/` + `apps/server/src/services/agentRuntime/`.
> Purpose: settle how LobeHub separates runtime / transport / observability so Mera
> can build `@mera/agent-runtime` and observability further without mixing responsibilities.

## 1. Package overview

| LobeHub package                                   | Role                                                                                                                     | Depends on OTel?                                                                             |
| ------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------- |
| `@lobechat/agent-runtime`                         | Engine + instruction protocol + Agent interface + transport ports + pure executor                                         | **No** (`package.json` only has context-engine, types, ajv, es-toolkit, p-map, partial-json) |
| `@lobechat/observability-otel`                    | OTel SDK register (traces + metrics over OTLP HTTP), API re-export, gen-ai semconv, attribute builder + tracer for agent-runtime | Yes (this is the only package that knows OTel)                                                        |
| `@lobechat/llm-generation-tracing`                | Stores full prompt/input/output/raw_output/system_prompt in blob + summary row for a few `generateObject` scenarios              | No (internal tracing, **contains content**)                                                      |
| `@lobechat/agent-tracing`                         | Offline snapshot/trajectory for CLI inspect/replay/context-lint                                                             | No (debug tooling, **contains full snapshots**)                                               |
| `apps/server/...AgentRuntime` + `...agentRuntime` | Real host: DB/Redis/lock/queue/hooks + transport adapters + OTel span wiring                                                    | Yes (instrumentation lives here)                                                                |

The most important point: **the core runtime does not import OTel**. It only exposes
transport seams; the server is where spans/metrics are attached. As a result, the same
runtime can run on server, browser, or device without pulling the observability SDK
into the client.

## 2. Three-layer architecture

```text
Agent (brain, stateless)
  runner(context, state) -> AgentInstruction | AgentInstruction[]
  (GeneralChatAgent, GraphAgent, …)
        │
        ▼
AgentRuntime (engine)
  step(state, context) -> { events, newState, nextContext }
  runs instructions through executors: built-in or host-bound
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

### 2.1 `Agent` — pure brain, no state

`types/instruction.ts` defines `Agent { runner(context, state), modelRuntime?,
tools?, calculateUsage?, calculateCost?, executors? }`. `runner` receives
`AgentRuntimeContext` (phase + payload + session + stepContext) and returns one
or more instructions. The agent does not call DB/transport itself; it only decides
the next step.

`GeneralChatAgent` is the default brain:

- `init` / `user_input` → `call_llm` (with tools, compression budget, attachment
  preview).
- `llm_result` → if there is a tool call: filter the allow-list, block empty-args / over-budget,
  classify tools requiring human approval; return instruction `call_tool` /
  `call_tools_batch` / `resolve_blocked_tools` / `request_human_approve`; if
  there is no tool call → `finish`.
- `tool_result` / `tools_batch_result` → back to `call_llm`.
- `interrupted` → `resolve_aborted_tools` or `finish`.
- There is a feedback loop for unresolved tool names (limited to 2 consecutive times),
  force-finish when max steps/time limit is reached, and dynamic intervention audit.

### 2.2 `AgentRuntime` — instruction execution engine

`core/runtime.ts` (~1,156 lines):

- Takes `agent` + `config { executors?, getOperation?, operationId? }`.
- Executor priority: `agent.executors` > `config.executors` > built-in.
- Each `step()` clones state, increments `stepCount`, checks `maxSteps`/`timeLimit`,
  gets instructions from `agent.runner`, normalizes them, runs them **sequentially** within the step,
  collects `events`, updates state/usage/cost, and stops if the state is blocked
  (`waiting_for_human`, `waiting_for_async_tool`, `interrupted`).
- The error path still preserves progress made so far (`latestState`) and records the number of LLM attempts
  that actually occurred (`getLlmAttemptCount`).
- `nextContext` is only returned when the state is not blocked; this is the signal for the outer loop
  to stop or continue.
- Built-in executors include `call_llm`, `call_tool`, `finish`,
  `request_human_approve|prompt|select`, `resolve_blocked_tools` and the fallback
  `executeToolsBatch`.

`loop/index.ts` (`runAgentLoop`) is the shared loop across hosts:

- The host passes `step` (server step = claim lock + persist + hooks + trace; client
  step = call `runtime.step` directly).
- The loop only owns **stop conditions** and the next context. Stop reasons:
  `done`, `error`, `interrupted`, `parked`, `cost_limit`, `max_steps`,
  `no_next_context`.
- Thanks to this, server/browser/device do not each rewrite different "when to stop" logic.

### 2.3 Instruction / event / state protocol

Instruction types in `types/instruction.ts`:

- LLM: `call_llm`
- Tool: `call_tool`, `call_tools_batch`, `resolve_blocked_tools`,
  `resolve_aborted_tools`
- Context: `compress_context`
- Sub-agent: `exec_sub_agent`, `exec_sub_agents`
- Human: `request_human_approve`, `request_human_prompt`,
  `request_human_select`
- End: `finish`

Event types in `types/event.ts`:

- `init`, `llm_start`, `llm_stream`, `llm_result`, `stream_retry`
- `tool_pending`, `tool_result`
- `human_approve_required`, `human_prompt_required`, `human_select_required`
- `interrupted`, `resumed`
- `compression_complete`, `compression_error`
- `done`, `error`

State (`types/state.ts`) is a plain serializable object, containing `origin` (agent,
topic, thread, parent/child lineage, principal/policy/plan/host), `messages`,
`usage`, `cost`, `modelRuntimeConfig`, `pendingToolsCalling`, and the statuses
`waiting_for_human` / `waiting_for_async_tool` / `interrupted`. State lives on the
host (the server stores it in DB/Redis), not inside the runtime package.

## 3. Transport ports — IO boundary

`AgentRuntimeHost` (`transport/host.ts`):

```ts
interface AgentRuntimeHost {
  lifecycle?: LifecycleSink;
  operation: RuntimeOperationContext;
  transports: RuntimeTransports;
}
```

`RuntimeTransports` consists of optional ports (only asserted by executors that need them):

| Port             | Main role                                                                 |
| ---------------- | ----------------------------------------------------------------------------- |
| `llm`            | `runAttempt`, `retryPolicy`, `createTrace`, `stream`, `streamWithContext`     |
| `context`        | `build()` assembles the final request (messages/tools/model params/context replay) |
| `messages`       | find/create/update messages, commit context replay snapshot, query UI messages |
| `tools`          | `run(call, context)`, retry policy, beforeToolCall, cost/hook                 |
| `stream`         | publish chunk/event/error outward (SSE/Redis/UI)                              |
| `blob`           | store large payloads (attachment preview, images…)                            |
| `compression`    | auxiliary model for cold compression, separate transport                      |
| `subAgent`       | dispatch sub-agent via a separate operation                                   |
| `operationStore` | read/write operation state to guard interrupt/resume                          |

Because of these ports, the `agent-runtime` package does not import `@lobechat/model-runtime`,
DB, Redis, or HTTP. The server adapter (`ServerLLMTransport`, `ServerToolTransport`,
`ServerMessageTransport`, …) is where the real infrastructure is wired in.

## 4. Flow of one turn on the server

1. `AgentRuntimeService.executeStep` creates the OTel span `invoke_agent`, then calls
   `runtime.step(state, context)` via `createAgentRuntime` (with executors from
   `createAgentRuntimeExecutors(buildHost(ctx))`).
2. `call_llm` executor:
   - finds/creates the assistant message (idempotency key based on
     `operationId:stepIndex:instructionIndex`);
   - `contextBuilder.build()` builds the final request (system/memory/knowledge,
     history compression, tool schema, replay snapshot…);
   - checks the compression budget **after building**; if needed, returns
     `nextContext.phase = 'compression_required'` so the host runs
     `compress_context` (warm-prefix reuses the exact cached prefix, or cold uses a
     cheaper model/the main model);
   - publishes `stream_start`, calls `llm.createTrace(input)` if the host supports it;
   - retry loop: `runAttempt` → classify error → retry/backoff or persist
     partial/error → finalize assistant message + tool calls;
   - closes the trace in `finally`.
3. `llm_result`: `GeneralChatAgent.runner` decides the next instruction;
   the runtime continues running instructions in the same step (tool batch, blocked tools,
   human approval…).
4. `call_tool` / `call_tools_batch`:
   - batch lane plan: calls marked `ordered` or todo mutations run sequentially; calls sharing
     the same resource (`serializeBy`) share a lane; the rest run in parallel;
   - dispatch + retry + race abort; return `ToolRunResult` and persist the tool message;
   - update usage/cost; may park into `waiting_for_async_tool` if the tool is
     deferred (client/device/sub-agent).
5. `AgentRuntimeService` saves the step, publishes events, records internal operation trace,
   records usage on the span, then decides the next step/queue/resume.

## 5. Mechanisms worth learning from

- **Agent / Runtime / Host are independently separated**: the brain decides, the engine executes
  instructions, the host owns IO and persistence. Mera currently folds the ReAct loop into the
  LangGraph server; separating along these lines makes it possible to test the runtime without a real DB/LLM,
  and lets instrumentation live in the host.
- **Explicit instruction protocol**: every action (LLM, tool, compress,
  sub-agent, human) is serializable data; the event stream is also data.
- **Context build is a transport**: the runtime does not assemble prompts itself. `context.build()`
  also returns `contextAccounting` to decide compression before calling the model.
- **Context replay snapshot**: stores the snapshot of the request that was sent so the next rebuild is
  byte-identical (cache hit), while simultaneously separating heavy payloads from state/Redis.
- **Retry policy belongs to transport**: classify error + max attempts + retry budget
  - waitForRetry live in the adapter; the core executor only coordinates the loop and trace.
- **Human-in-the-loop & async park**: state has explicit statuses; every pause goes
  through instruction/transport so it can resume.
- **Rich guardrails**: security blacklist audit, tool allow-list, empty-args
  reject, repeat guard, tool-call budget, unresolved-tool feedback, force-finish
  on max steps/time limit, cost limit.

## 6. Observability in LobeHub

### 6.1 Seams in the runtime package

`LLMTransport` has:

```ts
createTrace?: (input: LLMTraceInput) => LLMTrace;
interface LLMTrace {
  run: <T>(task: () => Promise<T>) => Promise<T>;
  onFirstChunk: () => void;
  recordResult?: (output: LLMAttemptOutput) => Promise<void> | void;
  close: (error?: unknown) => Promise<void> | void;
}
```

The `call_llm` executor calls `createTrace` once for the whole cluster of retry attempts; each
attempt runs inside `trace.run(...)`; `onFirstChunk` is passed down to
`runAttempt`; `recordResult` is called after finalizing; `close` is called in `finally`.
The input has `assistantMessageId`, `conversationId` (`state.origin.topicId`),
`model`, `provider`, and `context` (built output). **Note:** LobeHub passes
`context` into the trace input too, but the server adapter currently only uses metadata to set
spans; Mera must absolutely not record `context`/messages.

### 6.2 Server-side spans/metrics

| Location                                   | Span / metric                                         | Actual attributes                                                                                                                                                                                                                                                                                                      |
| ------------------------------------------ | ----------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `AgentRuntimeService/executeStep`          | `invoke_agent` (INTERNAL), active context wraps the whole step | `operationId`, `stepIndex`; after loading state adds `agent.id/name/description`, `conversationId` (`topicId`), `provider`, `requestModel`; at the end of the step sets input/output tokens, `stepCount`, completion reason. Each `executeStep` is one span (not one span for a whole multi-step operation)                        |
| `ServerLLMTransport` → `ServerLLMTrace`    | `chat <model>` (CLIENT)                               | `provider`, `requestModel`, `stream`, `maxTokens`, `temperature`, `topP`, `conversationId`, `operationId`, `stepIndex`; response: input/output tokens, cache-read, reasoning, finish reasons, TTFT (ms → seconds). Error: `recordException` + status message (contains raw message — **different from Mera's metadata-only policy**) |
| `ServerToolTransport.run`                  | `execute_tool <toolName>` (INTERNAL)                  | `toolName`, `toolType=function`, `toolSource`, `toolCallId`, `operationId`, `stepIndex`; result: `success`, `attempts`. The builder has fields `gen_ai.tool.call.arguments` / `result` ready-made but the call site currently **does not pass** args/result. Errors also use `recordException` + raw message                                      |
| `serverCallLlmContextBuilder`              | `context_engineering` (active span)                   | message count, token usage, window ratio, knowledge/memory injected, system role length, tool count, has images; message count is set after `messagesEngine`                                                                                                                                                                    |
| `observability-otel/modules/agent-runtime` | metric `agent_runtime_async_tool_resume_total`        | counts parent async tool resume attempts by outcome                                                                                                                                                                                                                                                                   |

### 6.3 Content-bearing parts not used by Mera

- `llm-generation-tracing`: stores `system_prompt`, `input`, `output`, `raw_output`,
  `schema`, `prompt_hash`, scenario/promptVersion in blob + DB summary. This is an
  eval/debug tool for `generateObject` scenarios, **not** metadata-only.
- `agent-tracing`: full snapshots/trajectories for CLI replay/context-lint.
- `OperationTraceRecorder`: internal per-step trace (including context-engine
  input/output, state, events) for operational debugging; sits outside OTel.
- `observability-otel/src/modules/agent-runtime/attributes.ts` declares both
  `ATTR_GEN_AI_TOOL_CALL_ARGUMENTS` and `ATTR_GEN_AI_TOOL_CALL_RESULT`; although the call
  site currently leaves them empty, Mera **should not** copy these fields into public
  semconv/helpers to avoid accidentally enabling content capture later.

### 6.4 LobeHub's OTel package

`@lobechat/observability-otel` only handles traces + metrics (OTLP HTTP), using
`NodeSDK` + auto-instrumentations-node + `HttpInstrumentation` +
`PgInstrumentation`, resource detector/attributes for Vercel/build/env, sampler,
and histogram view. The package has **no** logs exporter; logging is a separate layer.
Mera has already merged traces/metrics/logs into `@mera/observability` + pino bridge, so it
does not need to copy the SDK structure; it should only learn how to separate the **trace seam** from the core
runtime and how to name/attribute according to gen-ai semconv.

## 7. Comparison with Mera today

| Point                          | LobeHub                                                                                             | Mera today                                                                                                                                                       |
| ------------------------------ | --------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Agent brain                    | Stateless `Agent.runner` + `GeneralChatAgent`/`GraphAgent`                                          | Stateless `PrimaryAgent` (ReAct policy). Legacy LangGraph files in `apps/server/src/modules/agent-runtime/` are no longer used by chat/agent/memory services       |
| Engine                         | `AgentRuntime` + instruction/event/state + `runAgentLoop`                                           | `@mera/agent-runtime`: `AgentRuntime` + task/event/state + `runAgentLoop`; server adapters in `apps/server/src/integrations/agent-runtime/`                    |
| IO boundary                    | `AgentRuntimeHost` + 10 transport ports, package knows nothing about DB/HTTP                        | `AgentRuntimeHost` + `RuntimeTransports` (`llm`, `tools`, `context`, `compression`, `stream`, `subAgent`); package has no DB/HTTP/OTel imports                  |
| Model runtime                  | `@lobechat/model-runtime` via `LLMTransport` adapter                                                | `@mera/model-runtime` via `createModelRuntimeLlmTransport`; pricing from `@mera/model-catalog`                                                                  |
| Observation seam               | `LLMTrace` provided by `LLMTransport.createTrace`; tool span in tool transport; outer span in host service | `createLlmTrace` metadata-only trace in LLM transport, `withToolSpan` in tool transport, `startAgentSpan` per turn in server adapter; `run`/`streamAgent` run under the agent OTel context |
| Context nesting                | `executeStep` wraps the whole step in `context.with(invokeAgentCtx)`                                      | `runAgent`/`streamAgent` wrap `runtime.run` in `context.with(agentSpan.context)`; LLM/tool transports also receive `parentContext`                              |
| Error privacy                  | recordException + raw message in span status                                                     | only `error.type` and sanitized metadata; no raw exception/message (metadata-only policy)                                                                        |
| Multi-host                     | Server/browser/device share the same runtime, different hosts                                                  | Server only; browser/device not needed yet                                                                                                                       |
| Multi-agent                    | Full subagent/handoff/orchestrator instructions and async operations                                | Runtime exposes `createSubAgentTool`, `HandoffRuntime` and `OrchestratorRuntime` (plus default LLM supervisor); server HTTP surfaces still run one `PrimaryAgent` turn |
| Sub-agent / human / async park | Full instruction + status + resume support                                                             | `waiting_for_handoff`, `waiting_for_human` and `waiting_for_async_tool` with `resume`/`resumeAsyncTool`; subagent nesting guarded by `origin.depth` + `maxDepth` |

## 8. Implications before continuing observability work

1. **Keep instrumentation in the host/adapter, not embedded in the core runtime.** When splitting out
   `@mera/agent-runtime`, have the package export only pure transport/executors and a
   `createTrace`/lifecycle event-style seam (or let the server wrap executors with
   `startLlmSpan`/`withToolSpan` itself). Do not add `@opentelemetry/api` to the runtime
   package unless truly necessary.
2. **Settle the span scope before migrating.** With a multi-step/park/resume runtime,
   LobeHub creates `invoke_agent` **per step**; Mera currently creates it per agent turn. If
   a Mera turn is still one invocation (`runAgent`/`streamAgent`), keep per turn
   and add a `stepCount` attribute; if later steps are queued/resumed individually, decide
   how to connect traces across invocations (traceparent persisted in state/DB).
3. **Wrap active context around the entire stream and execute flow.** Learn from LobeHub's
   `executeStep`: every call site in the agent (LLM, tool, DB, HTTP) must run within
   `context.with(spanContext, …)`, including `streamAgent` while yielding asynchronously. Currently
   `streamAgent` only passes `parentContext` manually to LLM/tools, so DB/HTTP
   spans inside can lose their parent.
4. **Do not copy content-bearing fields.** Keep Mera's exclusion list unchanged:
   no `argumentsJson`, `resultJson`, `context`, prompt/completion,
   raw error message/stack, SQL, headers. If tool description/name is needed for
   debugging, only use tool name/type/source/success/attempts.
5. **Keep Langfuse as an OTLP backend, not an SDK.** LobeHub has additional
   content-bearing stores (`llm-generation-tracing`, `OperationTraceRecorder`); Mera
   deliberately does not use them in the metadata-only phase.
6. **Multi-agent wiring stays in the host.** The runtime exports subagent
   tool, handoff and orchestrator primitives, but the server HTTP surfaces
   still run a single `PrimaryAgent`. Adding multi-agent presets (roles,
   supervisor model, limits) belongs in server services/adapters, not in the
   runtime package.

## 9. Key reference files

- `packages/agent-runtime/src/core/runtime.ts` — the `AgentRuntime` engine.
- `packages/agent-runtime/src/loop/index.ts` — `runAgentLoop` + stop reasons.
- `packages/agent-runtime/src/agents/GeneralChatAgent.ts` — default brain.
- `packages/agent-runtime/src/types/{instruction,event,state,usage,hooks}.ts`.
- `packages/agent-runtime/src/transport/{host,llm,tool,message,stream,lifecycle}.ts`.
- `packages/agent-runtime/src/executors/{registry,callLlm,tool,compressContext,subAgent}.ts`.
- `packages/observability-otel/src/{node.ts,api.ts,gen-ai/semconv.ts}`.
- `packages/observability-otel/src/modules/agent-runtime/{attributes,semconv,index}.ts`.
- `apps/server/src/modules/AgentRuntime/adapters/ServerLLMTransport.ts`.
- `apps/server/src/modules/AgentRuntime/adapters/ServerToolTransport.ts`.
- `apps/server/src/modules/AgentRuntime/adapters/serverCallLlmContextBuilder.ts`.
- `apps/server/src/services/agentRuntime/AgentRuntimeService/executeStep/index.ts`.
