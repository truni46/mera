# LobeHub analysis — model provider layer

> Source: `lobehub/lobehub` @ `canary` (sparse clone of 2 packages, code read 2026-12-09).
> Purpose: understand how LobeHub builds the "model call" layer so it can be distilled into `@mera/model-runtime` + `@mera/model-catalog` (see `docs/architecture.md` §11).
> This is an **analysis note**, not yet a design decision for Mera.

## 1. Survey scope

| LobeHub package                                      | Role                                                  | Scale                       |
| ---------------------------------------------------- | ----------------------------------------------------- | --------------------------- |
| `packages/model-runtime` (`@lobechat/model-runtime`) | Behavior: model-calling adapters                     | 636 `.ts` files, 93 providers |
| `packages/model-bank` (`model-bank`)                 | Data: provider + model registry (static, JSON-like)   | 260 files                   |

Core point: LobeHub **splits in two** this layer — _behavior_ (runtime) and _data_ (bank) are two separate packages, with no circular imports between them other than `model-runtime` reading types/enums from `model-bank`.

## 2. `model-runtime` — four layers

```
Caller (service/server)
        │
        ▼
ModelRuntime            ← facade: lifecycle hooks (beforeChat/onFinal/onError...), decide branch
        │  wraps
        ▼
Provider runtime        ← LobeRuntimeAI (interface) — one class per vendor, `chat()/embeddings()/models()/...` are all OPTIONAL
        │  calls
        ▼
Protocol adapter        ← openaiChatCompletions | openaiResponses | anthropicMessages
        │  calls
        ▼
SDK client              ← openai / @anthropic-ai/sdk / google / ollama / ...
```

### 2.1 `LobeRuntimeAI` — capability interface (`core/BaseAI.ts`)

The interface only has a required `baseURL?`; everything else is **optional** — each provider declares exactly what it supports:

- `chat` (required in practice), `embeddings`, `generateObject`, `models`
- `createImage`, `createVideo`, `createMusic`, `textToSpeech`, `transcribe`, `decide`, `pullModel`, `checkCredentials`
- There is also a parallel abstract class `LobeOpenAICompatibleRuntime`.

In other words, capability is an **optional contract per feature**, not a rigid inheritance class.

### 2.2 `createOpenAICompatibleRuntime(factory)` — the 90% path

Most providers are just a `factory` object (`OpenAICompatibleFactoryOptions`) passed to a shared factory (`core/openaiCompatible/index.ts`, ~600 lines). The factory returns a class implementing `LobeRuntimeAI`, sharing all the logic.

Notable keys of `factory` (`factoryOptions.ts`):

| Key                                                        | What it does                                                                  |
| ---------------------------------------------------------- | ----------------------------------------------------------------------------- |
| `provider`, `baseURL`, `apiKey`                            | identity + default endpoint                                                   |
| `models`                                                   | function returning the model list, or `{ transformModel }`                    |
| `chatCompletion.handlePayload`                             | transforms the payload before sending (this is where each vendor "edits" the request) |
| `chatCompletion.contextPreFlight`                          | blocks requests exceeding the context window early, before spending a round-trip |
| `chatCompletion.handleStream`                              | parses the stream itself for unusual providers                                |
| `chatCompletion.useResponse` / `useResponseModels`         | routes to the OpenAI **Responses API**                                        |
| `generateObject.handleSchema` / `useToolsCalling`          | structured output; vendors without JSON mode support are emulated via tool calling |
| `customClient.createClient` / `createChatCompletionStream` | fully replaces the SDK client                                                 |
| `createImage` / `createVideo` / `decide`                   | override secondary capabilities                                               |
| `errorType`                                                | vendor-specific error codes                                                   |

Example of the most minimal provider — `providers/openai/index.ts`: just `{ baseURL, chatCompletion.handlePayload, models, provider }` then `createOpenAICompatibleRuntime(params)`.
Example of a provider with its own logic — `providers/deepseek/index.ts`: adds `chatPayload.ts`, `generateObject.ts`, `modelFetch.ts`, `runtimeModels.ts` alongside `index.ts`.

#### `payload` vs `options`

The same call has two data bags; do not mix them:

- **Payload** = request content that will be serialized and sent to the model: `messages`, `model`, `temperature`, `top_p`, `max_tokens`, `tools`, `response_format`, `stream`… In LobeHub, `chatCompletion.handlePayload(payload)` receives exactly this bag and is allowed to modify it per vendor. For example, OpenRouter's `handlePayload` converts `reasoning_effort`/`thinking` to `reasoning`, adds `modalities`/`image_config` for image models, and changes `model` to `model:online` when search is enabled. Mera's counterpart is `ChatPayload` (`types/chat.ts`).
- **Options** = transport concerns, never in the body: `apiKey`, `baseURL`, extra headers (`HTTP-Referer`, `X-OpenRouter-*`), `signal`/timeout, `onUsage` callback, debug flags. In LobeHub they live in `constructorOptions` (key, baseURL, defaultHeaders), `debug`, and the call parameters of the client. Mera's counterpart is `RequestOptions` (`types/common.ts`) + `RuntimeParams` when constructing the runtime.

Pragmatic boundary: if the upstream provider needs to see that field in the JSON → payload; if it only selects the endpoint/header/cancels the request/observes usage → options.

### 2.3 `RouterRuntime` — multi-SDK provider

DeepSeek is both OpenAI-compatible and Anthropic-compatible → `createRouterRuntime({ routers })` picks the child runtime by `sdkType` or by the `baseURL` pattern. This is the mechanism for providers with multiple "channels" (routes) and for fallback/retry across channels.

### 2.4 Protocol adapters + stream normalization

Three protocols are separated from providers:

- `openaiChatCompletions/` — `chat.ts` (orchestration), `messages.ts` (internal → OpenAI conversion), `stream.ts` (773 lines, chunk parsing), `nonStreamToStream.ts`, `generateObject.ts`.
- `openaiResponses/` — the Responses API variant (`inputs.ts`, `tools.ts`, `toolPairing.ts`, `toolAnchoring.ts`).
- `anthropicMessages/` — `messages.ts`, `payload.ts`, cache TTL, thinking config.

Key point: providers **do not** define event formats themselves. `stream.ts` normalizes every chunk into **a unified event**:

```
{ id, type, data }
type ∈ 'text' | 'reasoning' | 'tool_calls' | 'usage' | 'grounding' | 'stop' | 'error'
```

Thanks to this, the upper layer (UI/agent) reads only one format, and an unusual provider only needs to write one `handleStream`.

### 2.5 `ModelRuntime` — facade + hooks

`core/ModelRuntime.ts` (939 lines) is the shared entry: `ModelRuntime.initializeWithProvider(provider, params, hooks)` → `createProviderRuntime` looks up `providerRuntimeMap[provider]` (fallback `LobeOpenAI`). It:

- Applies **lifecycle hooks** (`ModelRuntimeHooks`): `beforeChat` (budget guard), `onChatFinal` (compute cost), `onChatError`/`onChatStreamError`, `onChatAttemptDiscarded` (channel replaced), and a similar set of hooks for generateObject/embeddings/tts/asr/decide.
- Hooks **must not break the response**: hook errors only call `console.error`, never rethrow.
- `decide` has native vs emulated branches.

### 2.6 Errors, usage, pricing

- `errors/` — taxonomy + `ErrorClassifier` + `refine` + `match` (per-vendor patterns) + i18n key; errors normalized into `ChatCompletionErrorPayload`.
- `usageConverters/` — `convertOpenAIUsage` / `convertAnthropicUsage`… → unified `ModelUsage` (input/output/cache tokens + cost).
- `utils/getModelPricing.ts`, `getModelMaxOutputs.ts`, `resolveSafeMaxTokens.ts` — price & limit lookup per model.

## 3. `model-bank` — provider + model data

Two types of static cards, one file per provider:

- `modelProviders/<id>.ts` → `ModelProviderCard`: `id, name, url, description, settings { sdkType, proxyUrl, showModelFetcher }, checkModel, modelList, chatModels`.
- `aiModels/<id>.ts` → array of `AIChatModelCard` (and image/embedding/tts/asr variants). For example fields: `id, displayName, description, family, generation, contextWindowTokens, maxOutput, pricing { units[] }, abilities { functionCall, reasoning, vision, structuredOutput... }, settings, type: 'chat'`.
- `const/modelProvider.ts` → `enum ModelProvider` (~93 values) is the **canonical identity key**, shared by `providerRuntimeMap` and `ModelProviderCard.id`.

Rich pricing: `units[]` with `strategy: 'fixed' | 'tiered' | 'lookup'` (cacheRead, textInput, textOutput, audio...), also benchmark/rating.

## 4. Mapping to Mera

`docs/architecture.md` §11 already lays out the mapping:

| LobeHub                      | Mera                                                                                                                   |
| ---------------------------- | ---------------------------------------------------------------------------------------------------------------------- |
| `model-runtime`              | `@mera/model-runtime` → `core/`, `providers/`, `errors/`                                                               |
| `model-bank`                 | `@mera/model-catalog` → `const/`, `providers/`, `models/`                                                              |
| `fetch-sse`                  | `streaming/`                                                                                                           |
| `token-estimator`            | `tokens/`                                                                                                              |
| `model-runtime` (embeddings) | Not yet in the package; integration temporarily in `apps/server/src/integrations/ai/embeddings.ts`, to be redesigned following LobeHub |

Mera constraint: `@mera/ai` **does not** know about HTTP/DB/tools/agents; it only "calls models".

### Worth keeping (core, high value)

1. **Separate behavior / data**: `providers/` (code) vs `models/` (registry) — avoids package bloat.
2. **Optional capability interface**: `MeraRuntimeAI { chat?, embeddings?, generateObject? }` instead of forcing every provider to implement everything.
3. **Shared factory for OpenAI-compatible vendors** (`createOpenAICompatibleRuntime`): Mera needs exactly this; most providers only declare `baseURL + key + model list`.
4. **Normalize streams into one event type** (`text/reasoning/tool_calls/usage/stop/error`) — agent-runtime and UI read only one format.
5. **Usage/pricing mapped to one shape** (`ModelUsage`) + per-model price lookup.
6. **Normalized errors** (`AppError` with code) instead of throwing raw strings.

### To drop at this stage (Mera does not need yet)

- `createImage / createVideo / createMusic / textToSpeech / transcribe / decide / pullModel / checkCredentials`.
- `RouterRuntime` (multi-channel/fallback) — add later when there is a real need.
- `openaiResponses` protocol — start with **chat completions**; add Responses when needed.
- Thick `ModelProviderCard` (sdkType/proxyUrl/checkModel) — Mera keeps a minimal card.
- 93 providers — start with 1–3 vendors (OpenAI-compatible + maybe Anthropic), add gradually.

### Points to decide before writing code

1. **What is Mera's internal stream standard?** (like LobeHub's `{id,type,data}`, or AI SDK-style `text-delta`?) — this decision touches `providers/`, `streaming/`, agent-runtime, and web.
2. **Model registry**: embedded statically (like model-bank) or DB/remote fetch? LobeHub has `showModelFetcher` to supplement at runtime.
3. **Provider using SDK or plain fetch?** LobeHub uses the `openai` SDK; Mera currently uses plain `fetch` in `core/openaiCompatible.ts` and the server's embedding integration. Keeping `fetch` avoids heavy dependencies + fits "knows nothing about HTTP" better.
4. **Does `models()` (dynamic model listing) fall in scope**, or only the static registry initially?
5. **Type/interface names** in `@mera/model-runtime`: follow `types.ts` or split `contracts.ts`.

## 5. End-to-end flow

### 5.1 Runtime initialization — from config to model-calling object

On the server side, the single entry point for **every** LLM call path (chat, agent transport, lambda router, async job) is `initModelRuntimeFromDB` (`apps/server/src/modules/ModelRuntime/index.ts`):

```
initModelRuntimeFromDB(db, userId, provider, workspaceId)
  1. AiProviderModel.getAiProviderById(provider, KeyVaultsGateKeeper.getUserKeyVaults)
       → read ai_providers row, decrypt keyVaults
  2. resolveRuntimeProvider(provider, settings.sdkType)
       → builtin: keep id as-is; custom: use sdkType (default 'openai')
  3. buildPayloadFromKeyVaults(keyVaults, runtimeProvider) → ClientSecretPayload
  4. (OAuth) ensureFreshOAuthToken if provider has refreshTokenGrant
  5. hooks = merge(business billing hooks, llm-generation tracing hook)
  6. initModelRuntimeWithUserPayload(provider, payload, {userId, workspaceId}, hooks)
```

`initModelRuntimeWithUserPayload` does 3 things:

1. **Validate** `baseURL` (guard against bad URLs/SSRF).
2. **Construct the provider instance**: `ModelRuntime.createProviderRuntime(runtimeProvider, {...getParamsFromPayload(provider, payload), ...params})`
   → `new providerRuntimeMap[provider](params)` (falls back to `LobeOpenAI` if absent from the map).
3. **Wrap**: `createUserEndpointGuardedRuntime(...)` (SSRF guard for user-declared endpoints) then `new ModelRuntime(runtime, hooks)`.

`getParamsFromPayload` is where **credentials are blended**: prefer the user payload, fall back to env vars (`OPENAI_API_KEY`, `OPENAI_PROXY_URL`, `AZURE_*`...), via `apiKeyManager.pick`. This is why `@mera/ai` must not read env/DB — LobeHub keeps that on the server layer, while provider runtime only receives `{ apiKey, baseURL }`.

### 5.2 Model loading & registration — three layers

**Layer 1 — static catalog (build-time, `model-bank`):**

- Each provider = 2 files: `modelProviders/<id>.ts` (provider card) + `aiModels/<id>.ts` (array of model cards).
- Aggregated in `modelProviders/index.ts` (`getDefaultModelProviderList()`, choosing business vs self-hosted) and `aiModels/index.ts`.
- `enum ModelProvider` is the identity key, matching `providerRuntimeMap` and card id. If you forget to export a provider in `aiModels/index.ts`, `genServerAiProvidersConfig` throws immediately.

**Layer 2 — dynamic catalog (server merge):** `genServerAiProvidersConfig(specificConfig, providers, models)`

- `loadModels()` (business catalog) + static `AiModels` + env vars `<PROVIDER>_MODEL_LIST` (`extractEnabledModels`, `transformToAiModelList`).
- → `ProviderConfig { enabled, enabledModels, serverModelLists, fetchOnClient }`.

**Layer 2b — runtime fetch from the vendor itself:** `runtime.models()` (e.g. OpenAI `client.models.list()`) → `processMultiProviderModelList` infers abilities by keyword (`MODEL_LIST_CONFIGS`) → `appendDecisionModels`. Cards have a `showModelFetcher` flag to turn this on/off.

**Layer 3 — resolve properties at runtime:** `getModelPropertyWithFallback(modelId, prop, providerId, models)`:
exact match (provider + id) → match id regardless of provider → default (for `type`, inferred via `EMBEDDING_MODEL_KEYWORDS`).
Similarly: `getModelPricing`, `getModelMaxOutputs`, `getModelType`, and `modelIdMapping` (maps **display id** → **real id sent to the vendor**).

> Summary: "model" is static data in the bank, **merged** with env/DB catalogs and the dynamic fetched catalog; at runtime it is looked up with **fallback** — not hard-coded in the provider.

### 5.3 Running completion / response

**Facade step** — `ModelRuntime.chat(payload, options)`:

1. Strip internal fields (`toolActivationPlan`) from `messages` so they do not leak to the vendor.
2. `applyHooks`: run `beforeChat` (budget guard), insert `onChatFinal` into `options.callback`.
3. Call `runtime.chat(payload, finalOptions)`.

**Provider step** — `createOpenAICompatibleRuntime` → `chat()`:

1. `normalizeToolsParameters` (fix malformed tool schemas).
2. Choose protocol: OpenAI **Responses** if `apiMode`/`useResponseModels`, otherwise **Chat Completions**.
3. `contextPreFlight`: block early if the input exceeds the context window.
4. `chatCompletion.handlePayload(payload, options)` — the only place where a vendor "edits" the request.
5. `chatViaChatCompletions`: `convertOpenAIMessages` (internal shape → OpenAI), merge sampling, `client.chat.completions.create({ stream, stream_options:{ include_usage } })`.

**Stream step** — `OpenAIStream` pipeline (only when `stream: true`):

```
AsyncIterable<vendor chunk>
  │ convertIterableToStream        AsyncIterable → ReadableStream (swallows errors into FIRST_CHUNK_ERROR)
  │ createFirstErrorHandleTransformer  error on first chunk → error event with errorType
  │ createTokenSpeedCalculator(transformOpenAIStream)
  │        vendor chunk → StreamProtocolChunk { text | reasoning | tool_calls | grounding | usage | stop | error }
  │        (also computes TPS and emits `speed` event)
  │ createModelEventTransformer   wraps into ModelStreamEvent; missing terminal → error ProviderStreamInterrupted
  │ createEventCallbacksTransformer   fires callbacks + collects OnFinishData, runs onCompletion/onFinal
  │ createSSEEncoder              id:…\nevent:<type>\ndata:<json>\n\n
  ▼
StreamingResponse()  →  Response (content-type: text/event-stream)
```

**Non-stream**: uses `transformResponseToStream` to turn the completion into a 1-chunk stream, then runs the **same** pipeline (`enableStreaming:false`) — the output is still a streamed `Response` for consistency; only `responseMode: 'json'` aggregates it back into JSON.

**Caller side** (`ServerLLMTransport.runAttemptWithRuntime`):

```ts
const response = await runtime.chat(payload, {
  callback: { onCompletion, onError, onText, onToolsCalling, onUsage },
  metadata: { topicId, trigger, billingAgentId },
  user: userId,
});
await consumeStreamUntilDone(response); // consume fully so callbacks finish
```

The runtime is **cached per provider** (`modelRuntimePromises`), not rebuilt on every request.

## 6. Suggested next steps

1. Settle the 5 points above (especially #1 stream format).
2. Write `packages/model-runtime/src/types/` (`AIModelRuntime` interface + payload/event types).
3. Write `core/openaiCompatible.ts` (one factory, using `fetch`) and provider folders in `providers/<id>/`.
4. Write `__tests__/` for the factory/provider (mock `fetch`).
5. Update `docs/architecture.md` §11 to match reality.

## 7. Logging & diagnostics (added 2026-12-15)

LobeHub **does not have a single logger** in `model-runtime`; logging is split into three layers, separated from one another:

| Layer                          | Mechanism                                                                                                                                                                                               | When enabled                                                                                  | Content                                                                                                                                                                                                                                                                                                           |
| ---------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| **Lifecycle debug**          | `debug` package, namespace `lobe-model-runtime:<provider>:<capability>` (`:chat`, `:generateObject`, `:error`, `:embeddings`, `:transcribe`…)                                                        | env var `DEBUG=lobe-model-runtime:*` (or a specific namespace); when disabled it is almost a no-op | metadata: model, message/chunk count, error state, protocol switches — **not** emitted outside the process                                                                                                                                                                                                             |
| **Raw payload/stream debug** | `params.debug.chatCompletion()` (each provider wires its own env var, e.g. OpenRouter: `DEBUG_OPENROUTER_CHAT_COMPLETION === '1'`); helpers `debugPayload`, `debugResponse`, `debugStream` use `console.log` | opt-in per provider                                                                         | prints the full request/response/raw SSE chunks — contains prompts and model output so use it only locally. The stream is `tee()`'d into a production copy + a debug copy so chunks are not stolen                                                                                                                                               |
| **Production observability** | `@lobechat/observability-otel` (OpenTelemetry SDK: HTTP/PG/auto instrumentation, trace + metric OTLP export) and `providerDiagnostics` in the runtime                                                  | env `ENABLE_TELEMETRY` (dev also needs `ENABLE_TELEMETRY_IN_DEV`)                              | `providerDiagnostics` attaches to `options.diagnostics`: stores `providerRequest` (payload + sentAt), a response headers allowlist (request-id, x-request-id, cf-ray…), bounded raw events/raw response (cap 128 events / 256KB), text/thinking/tool char stats, timing, truncated errors. Contains no API key/auth headers |

Design points worth learning:

- **Logging is separated from payload**: `log` only receives metadata; to see the body you must deliberately enable the raw flag, avoiding accidental prompt logging in production.
- **Namespace per provider + capability**: enable exactly the provider being debugged without noise from other providers.
- **Endpoint is desensitized** (`desensitizeUrl`) before going into errors/logs (does not leak path/key in the URL).
- **Stream debug does not consume the real stream** thanks to `tee()`, and the debug copy catches errors separately (`catch(console.error)`) so it cannot break the request.
- **Telemetry is separated from logging**: trace/metric go through OTel, diagnostics are request-scoped data with a size limit, not based on log text for analysis.
- **Errors are truncated** (`MAX_DETAIL_LENGTH`/`MAX_RECORDED_ERROR_MESSAGE_LENGTH`) to avoid echoing the whole request/secret into logs.

Mera applies a lighter version: `core/debug.ts` uses the same `debug` package (namespace `mera-model-runtime:<provider>:<capability>`), `params.debug` enables raw dumps via `providerDebug()` (namespace `:raw`), raw streams use `tee()` and never log headers/API keys; OTel/providerDiagnostics are not taken into the runtime yet — to be handled later at the server layer via hooks/pino logger.
