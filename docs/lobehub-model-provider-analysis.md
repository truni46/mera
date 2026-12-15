# Phân tích Lobehub — tầng model provider

> Nguồn: `lobehub/lobehub` @ `canary` (sparse clone 2 package, đọc code 2026-12-09).
> Mục đích: hiểu Lobehub dựng tầng "gọi model" thế nào, để chắt lọc vào `@mera/model-runtime` + `@mera/model-catalog` (xem `docs/architecture.md` §11).
> Đây là **ghi chép phân tích**, chưa phải quyết định thiết kế cho Mera.

## 1. Phạm vi khảo sát

| Package Lobehub                                      | Vai trò                                              | Quy mô                      |
| ---------------------------------------------------- | ---------------------------------------------------- | --------------------------- |
| `packages/model-runtime` (`@lobechat/model-runtime`) | Hành vi: adapter gọi model                           | 636 file `.ts`, 93 provider |
| `packages/model-bank` (`model-bank`)                 | Dữ liệu: registry provider + model (tĩnh, JSON-like) | 260 file                    |

Điểm cốt lõi: Lobehub **tách đôi** tầng này — _hành vi_ (runtime) và _dữ liệu_ (bank) là hai package riêng, không import vòng vào nhau ngoài việc `model-runtime` đọc type/enum từ `model-bank`.

## 2. `model-runtime` — bốn tầng

```
Người gọi (service/server)
        │
        ▼
ModelRuntime            ← facade: hooks vòng đời (beforeChat/onFinal/onError...), phân nhánh decide
        │  bọc
        ▼
Provider runtime        ← LobeRuntimeAI (interface) — một class mỗi hãng, `chat()/embeddings()/models()/...` đều OPTIONAL
        │  gọi
        ▼
Protocol adapter        ← openaiChatCompletions | openaiResponses | anthropicMessages
        │  gọi
        ▼
SDK client              ← openai / @anthropic-ai/sdk / google / ollama / ...
```

### 2.1 `LobeRuntimeAI` — interface năng lực (`core/BaseAI.ts`)

Interface chỉ có `baseURL?` bắt buộc, còn lại **đều optional** — mỗi provider khai báo đúng thứ nó phục vụ:

- `chat` (bắt buộc trên thực tế), `embeddings`, `generateObject`, `models`
- `createImage`, `createVideo`, `createMusic`, `textToSpeech`, `transcribe`, `decide`, `pullModel`, `checkCredentials`
- Có cả `LobeOpenAICompatibleRuntime` abstract class song song.

Nghĩa là năng lực (capability) là **hợp đồng tuỳ chọn theo tính năng**, không phải một class kế thừa cứng.

### 2.2 `createOpenAICompatibleRuntime(factory)` — con đường 90%

Hầu hết provider chỉ là một object `factory` (`OpenAICompatibleFactoryOptions`) truyền vào một factory chung (`core/openaiCompatible/index.ts`, ~600 dòng). Factory trả về một class implement `LobeRuntimeAI`, dùng chung toàn bộ logic.

Các khoá đáng chú ý của `factory` (`factoryOptions.ts`):

| Khoá                                                       | Việc                                                                          |
| ---------------------------------------------------------- | ----------------------------------------------------------------------------- |
| `provider`, `baseURL`, `apiKey`                            | định danh + mặc định endpoint                                                 |
| `models`                                                   | hàm lấy danh sách model, hoặc `{ transformModel }`                            |
| `chatCompletion.handlePayload`                             | biến đổi payload trước khi gửi (đây là chỗ mỗi hãng "sửa" request)            |
| `chatCompletion.contextPreFlight`                          | chặn sớm request vượt context window trước khi tốn round-trip                 |
| `chatCompletion.handleStream`                              | tự parse stream nếu provider lạ                                               |
| `chatCompletion.useResponse` / `useResponseModels`         | định tuyến sang OpenAI **Responses API**                                      |
| `generateObject.handleSchema` / `useToolsCalling`          | structured output; hãng không hỗ trợ JSON mode thì mô phỏng bằng tool calling |
| `customClient.createClient` / `createChatCompletionStream` | thay hẳn SDK client                                                           |
| `createImage` / `createVideo` / `decide`                   | override năng lực phụ                                                         |
| `errorType`                                                | mã lỗi riêng của hãng                                                         |

Ví dụ provider tối giản nhất — `providers/openai/index.ts`: chỉ là `{ baseURL, chatCompletion.handlePayload, models, provider }` rồi `createOpenAICompatibleRuntime(params)`.
Ví dụ provider có logic riêng — `providers/deepseek/index.ts`: thêm `chatPayload.ts`, `generateObject.ts`, `modelFetch.ts`, `runtimeModels.ts` cạnh `index.ts`.

#### `payload` vs `options`

Cùng một lời gọi có hai túi dữ liệu, đừng trộn chúng:

- **Payload** = nội dung của request, sẽ được serialize gửi lên model: `messages`, `model`, `temperature`, `top_p`, `max_tokens`, `tools`, `response_format`, `stream`… Ở Lobehub, `chatCompletion.handlePayload(payload)` nhận đúng túi này và được phép sửa theo hãng. Ví dụ OpenRouter `handlePayload` đổi `reasoning_effort`/`thinking` thành `reasoning`, thêm `modalities`/`image_config` cho model ảnh, và đổi `model` thành `model:online` khi bật search. Mera tương ứng `ChatPayload` (`types/chat.ts`).
- **Options** = chuyện vận chuyển, không bao giờ nằm trong body: `apiKey`, `baseURL`, header phụ (`HTTP-Referer`, `X-OpenRouter-*`), `signal`/timeout, callback `onUsage`, cờ debug. Ở Lobehub chúng nằm ở `constructorOptions` (key, baseURL, defaultHeaders), `debug`, và tham số của lời gọi client. Mera tương ứng `RequestOptions` (`types/common.ts`) + `RuntimeParams` lúc dựng runtime.

Ranh giới thực dụng: nếu provider upstream cần thấy field đó trong JSON → payload; nếu chỉ để chọn endpoint/header/huỷ request/quan sát usage → options.

### 2.3 `RouterRuntime` — provider nhiều SDK

DeepSeek vừa OpenAI-compatible vừa Anthropic-compatible → `createRouterRuntime({ routers })` chọn runtime con theo `sdkType` hoặc theo mẫu `baseURL`. Đây là cơ chế cho provider có nhiều "kênh" (route) và cho fallback/retry giữa các kênh.

### 2.4 Protocol adapter + chuẩn hoá stream

Ba protocol tách riêng khỏi provider:

- `openaiChatCompletions/` — `chat.ts` (điều phối), `messages.ts` (convert nội bộ → OpenAI), `stream.ts` (773 dòng, parse chunk), `nonStreamToStream.ts`, `generateObject.ts`.
- `openaiResponses/` — biến thể Responses API (`inputs.ts`, `tools.ts`, `toolPairing.ts`, `toolAnchoring.ts`).
- `anthropicMessages/` — `messages.ts`, `payload.ts`, cache TTL, thinking config.

Mấu chốt: provider **không** tự định nghĩa format sự kiện. `stream.ts` chuẩn hoá mọi chunk thành **sự kiện thống nhất**:

```
{ id, type, data }
type ∈ 'text' | 'reasoning' | 'tool_calls' | 'usage' | 'grounding' | 'stop' | 'error'
```

Nhờ vậy tầng trên (UI/agent) chỉ đọc một format, và provider lạ chỉ cần viết một `handleStream`.

### 2.5 `ModelRuntime` — facade + hooks

`core/ModelRuntime.ts` (939 dòng) là entry chung: `ModelRuntime.initializeWithProvider(provider, params, hooks)` → `createProviderRuntime` tra `providerRuntimeMap[provider]` (fallback `LobeOpenAI`). Nó:

- Áp **hooks vòng đời** (`ModelRuntimeHooks`): `beforeChat` (chặn ngân sách), `onChatFinal` (tính cost), `onChatError`/`onChatStreamError`, `onChatAttemptDiscarded` (kênh bị thay), và bộ hooks tương tự cho generateObject/embeddings/tts/asr/decide.
- Hook **không được phá response**: lỗi hook chỉ `console.error`, không rethrow.
- `decide` có nhánh native vs emulated.

### 2.6 Lỗi, usage, pricing

- `errors/` — taxonomy + `ErrorClassifier` + `refine` + `match` (pattern theo hãng) + i18n key; lỗi chuẩn hoá về `ChatCompletionErrorPayload`.
- `usageConverters/` — `convertOpenAIUsage` / `convertAnthropicUsage`… → `ModelUsage` thống nhất (token vào/ra/cache + cost).
- `utils/getModelPricing.ts`, `getModelMaxOutputs.ts`, `resolveSafeMaxTokens.ts` — tra giá & giới hạn theo model.

## 3. `model-bank` — dữ liệu provider + model

Hai loại card tĩnh, mỗi provider một file:

- `modelProviders/<id>.ts` → `ModelProviderCard`: `id, name, url, description, settings { sdkType, proxyUrl, showModelFetcher }, checkModel, modelList, chatModels`.
- `aiModels/<id>.ts` → mảng `AIChatModelCard` (và biến thể image/embedding/tts/asr). Ví dụ field: `id, displayName, description, family, generation, contextWindowTokens, maxOutput, pricing { units[] }, abilities { functionCall, reasoning, vision, structuredOutput... }, settings, type: 'chat'`.
- `const/modelProvider.ts` → `enum ModelProvider` (~93 giá trị) là **khoá định danh chuẩn**, dùng chung làm `providerRuntimeMap` và `ModelProviderCard.id`.

Pricing giàu: `units[]` với `strategy: 'fixed' | 'tiered' | 'lookup'` (cacheRead, textInput, textOutput, audio...), có cả benchmark/rating.

## 4. Đối chiếu sang Mera

`docs/architecture.md` §11 đã vạch mapping sẵn:

| Lobehub                      | Mera                                                                                                                   |
| ---------------------------- | ---------------------------------------------------------------------------------------------------------------------- |
| `model-runtime`              | `@mera/model-runtime` → `core/`, `providers/`, `errors/`                                                               |
| `model-bank`                 | `@mera/model-catalog` → `const/`, `providers/`, `models/`                                                              |
| `fetch-sse`                  | `streaming/`                                                                                                           |
| `token-estimator`            | `tokens/`                                                                                                              |
| `model-runtime` (embeddings) | Chưa có trong package; integration tạm ở `apps/server/src/integrations/ai/embeddings.ts`, sẽ thiết kế lại theo LobeHub |

Ràng buộc Mera: `@mera/ai` **không** biết HTTP/DB/tool/agent, chỉ "gọi model".

### Nên giữ (lõi, giá trị cao)

1. **Tách hành vi / dữ liệu**: `providers/` (code) vs `models/` (registry) — tránh package phình.
2. **Interface năng lực optional**: `MeraRuntimeAI { chat?, embeddings?, generateObject? }` thay vì ép mọi provider implement đủ.
3. **Factory dùng chung cho hãng OpenAI-compatible** (`createOpenAICompatibleRuntime`): mera cần đúng cái này; provider phần lớn chỉ khai `baseURL + key + model list`.
4. **Chuẩn hoá stream về một event type** (`text/reasoning/tool_calls/usage/stop/error`) — agent-runtime và UI chỉ đọc một format.
5. **Usage/pricing chuyển về một shape** (`ModelUsage`) + tra giá theo model.
6. **Lỗi chuẩn hoá** (`AppError` với code) thay vì throw chuỗi thô.

### Nên bỏ ở giai đoạn này (Mera chưa cần)

- `createImage / createVideo / createMusic / textToSpeech / transcribe / decide / pullModel / checkCredentials`.
- `RouterRuntime` (multi-kênh/fallback) — thêm sau khi có nhu cầu thực.
- `openaiResponses` protocol — bắt đầu bằng **chat completions**; thêm Responses khi cần.
- `ModelProviderCard` dày (sdkType/proxyUrl/checkModel) — mera giữ card tối thiểu.
- 93 provider — bắt đầu 1–3 hãng (OpenAI-compatible + maybe Anthropic), thêm dần.

### Điểm cần quyết trước khi viết code

1. **Chuẩn stream nội bộ của Mera** là gì? (giống Lobehub `{id,type,data}`, hay kiểu AI SDK `text-delta`?) — quyết định này chạm cả `providers/`, `streaming/`, agent-runtime, web.
2. **Registry model**: nhúng tĩnh (như model-bank) hay DB/remote fetch? Lobehub có `showModelFetcher` để bổ sung runtime.
3. **Provider dùng SDK hay fetch thuần?** Lobehub dùng `openai` SDK; mera hiện dùng `fetch` thuần trong `core/openaiCompatible.ts` và integration embedding của server. Giữ `fetch` sẽ tránh phụ thuộc nặng + hợp "không biết HTTP" hơn.
4. **`models()` (liệt kê model động) có nằm trong scope** hay chỉ registry tĩnh ban đầu?
5. **Tên type/interface** trong `@mera/model-runtime`: theo `types.ts` hay tách `contracts.ts`.

## 5. Luồng hoạt động (end-to-end)

### 5.1 Khởi tạo runtime — từ config tới đối tượng gọi model

Phía server, điểm vào duy nhất cho **mọi** đường gọi LLM (chat, agent transport, lambda router, job async) là `initModelRuntimeFromDB` (`apps/server/src/modules/ModelRuntime/index.ts`):

```
initModelRuntimeFromDB(db, userId, provider, workspaceId)
  1. AiProviderModel.getAiProviderById(provider, KeyVaultsGateKeeper.getUserKeyVaults)
       → đọc row ai_providers, giải mã keyVaults
  2. resolveRuntimeProvider(provider, settings.sdkType)
       → builtin: giữ nguyên id; custom: dùng sdkType (mặc định 'openai')
  3. buildPayloadFromKeyVaults(keyVaults, runtimeProvider) → ClientSecretPayload
  4. (OAuth) ensureFreshOAuthToken nếu provider có refreshTokenGrant
  5. hooks = merge(business billing hooks, llm-generation tracing hook)
  6. initModelRuntimeWithUserPayload(provider, payload, {userId, workspaceId}, hooks)
```

`initModelRuntimeWithUserPayload` làm 3 việc:

1. **Validate** `baseURL` (chống URL rác/SSRF).
2. **Dựng provider instance**: `ModelRuntime.createProviderRuntime(runtimeProvider, {...getParamsFromPayload(provider, payload), ...params})`
   → `new providerRuntimeMap[provider](params)` (không có trong map thì fallback `LobeOpenAI`).
3. **Bọc**: `createUserEndpointGuardedRuntime(...)` (chặn SSRF cho endpoint do user khai) rồi `new ModelRuntime(runtime, hooks)`.

`getParamsFromPayload` là chỗ **hoà trộn credential**: ưu tiên payload của user, fallback biến env (`OPENAI_API_KEY`, `OPENAI_PROXY_URL`, `AZURE_*`...), qua `apiKeyManager.pick`. Đây là lý do `@mera/ai` không được đọc env/DB — Lobehub giữ việc đó ở tầng server, còn provider runtime chỉ nhận `{ apiKey, baseURL }`.

### 5.2 Cơ chế load & đăng ký model — ba tầng

**Tầng 1 — catalog tĩnh (build-time, `model-bank`):**

- Mỗi provider = 2 file: `modelProviders/<id>.ts` (card provider) + `aiModels/<id>.ts` (mảng model card).
- Gom lại ở `modelProviders/index.ts` (`getDefaultModelProviderList()`, chọn business vs self-hosted) và `aiModels/index.ts`.
- `enum ModelProvider` là khoá định danh, khớp `providerRuntimeMap` và card id. Nếu quên export provider trong `aiModels/index.ts` thì `genServerAiProvidersConfig` throw ngay.

**Tầng 2 — catalog động (server merge):** `genServerAiProvidersConfig(specificConfig, providers, models)`

- `loadModels()` (business catalog) + static `AiModels` + biến env `<PROVIDER>_MODEL_LIST` (`extractEnabledModels`, `transformToAiModelList`).
- → `ProviderConfig { enabled, enabledModels, serverModelLists, fetchOnClient }`.

**Tầng 2b — fetch runtime từ chính hãng:** `runtime.models()` (vd OpenAI `client.models.list()`) → `processMultiProviderModelList` suy ra ability bằng keyword (`MODEL_LIST_CONFIGS`) → `appendDecisionModels`. Card có cờ `showModelFetcher` để bật/tắt.

**Tầng 3 — resolve thuộc tính khi chạy:** `getModelPropertyWithFallback(modelId, prop, providerId, models)`:
exact match (provider + id) → match id bất kể provider → default (riêng `type` đoán qua `EMBEDDING_MODEL_KEYWORDS`).
Tương tự: `getModelPricing`, `getModelMaxOutputs`, `getModelType`, và `modelIdMapping` (đổi **id hiển thị** → **id thật gửi lên hãng**).

> Tóm ý: "model" là dữ liệu tĩnh trong bank, **merge** với catalog env/DB và catalog fetch động; khi chạy thì tra cứu có **fallback** — không hard-code ở provider.

### 5.3 Vận hành completion / response

**Bước facade** — `ModelRuntime.chat(payload, options)`:

1. Gỡ field nội bộ (`toolActivationPlan`) khỏi `messages` để không lọt xuống hãng.
2. `applyHooks`: chạy `beforeChat` (chặn ngân sách), chèn `onChatFinal` vào `options.callback`.
3. Gọi `runtime.chat(payload, finalOptions)`.

**Bước provider** — `createOpenAICompatibleRuntime` → `chat()`:

1. `normalizeToolsParameters` (sửa schema tool lỗi).
2. Chọn protocol: OpenAI **Responses** nếu `apiMode`/`useResponseModels`, còn lại **Chat Completions**.
3. `contextPreFlight`: chặn sớm nếu input vượt context window.
4. `chatCompletion.handlePayload(payload, options)` — điểm duy nhất hãng "sửa" request.
5. `chatViaChatCompletions`: `convertOpenAIMessages` (shape nội bộ → OpenAI), gộp sampling, `client.chat.completions.create({ stream, stream_options:{ include_usage } })`.

**Bước stream** — pipeline `OpenAIStream` (chỉ khi `stream: true`):

```
AsyncIterable<chunk hãng>
  │ convertIterableToStream        AsyncIterable → ReadableStream (nuốt lỗi thành FIRST_CHUNK_ERROR)
  │ createFirstErrorHandleTransformer   lỗi ở chunk đầu → event error có errorType
  │ createTokenSpeedCalculator(transformOpenAIStream)
  │        chunk hãng → StreamProtocolChunk { text | reasoning | tool_calls | grounding | usage | stop | error }
  │        (đồng thời tính TPS và phát event `speed`)
  │ createModelEventTransformer   bọc thành ModelStreamEvent; thiếu terminal → error ProviderStreamInterrupted
  │ createEventCallbacksTransformer    bắn callback + gom OnFinishData, chạy onCompletion/onFinal
  │ createSSEEncoder              id:…\nevent:<type>\ndata:<json>\n\n
  ▼
StreamingResponse()  →  Response (content-type: text/event-stream)
```

**Non-stream**: dùng `transformResponseToStream` biến completion thành stream 1 chunk rồi chạy **cùng** pipeline (`enableStreaming:false`) — đầu ra vẫn là `Response` stream cho thống nhất; chỉ `responseMode: 'json'` mới gom lại thành JSON.

**Phía gọi** (`ServerLLMTransport.runAttemptWithRuntime`):

```ts
const response = await runtime.chat(payload, {
  callback: { onCompletion, onError, onText, onToolsCalling, onUsage },
  metadata: { topicId, trigger, billingAgentId },
  user: userId,
});
await consumeStreamUntilDone(response); // đọc hết để callback chạy xong
```

Runtime được **cache theo provider** (`modelRuntimePromises`), không dựng lại mỗi request.

## 6. Việc kế tiếp đề xuất

1. Chốt 5 điểm trên (nhất là #1 format stream).
2. Viết `packages/model-runtime/src/types/` (interface `AIModelRuntime` + payload/event types).
3. Viết `core/openaiCompatible.ts` (một factory, dùng `fetch`) và provider folders trong `providers/<id>/`.
4. Viết test `__tests__/` cho factory/provider (mock `fetch`).
5. Cập nhật `docs/architecture.md` §11 khớp thực tế.

## 7. Logging & diagnostics (bổ sung 2026-12-15)

Lobehub **không có một logger duy nhất** trong `model-runtime`; logging chia ba lớp, tách khỏi nhau:

| Lớp                          | Cơ chế                                                                                                                                                                                               | Khi nào bật                                                                                  | Nội dung                                                                                                                                                                                                                                                                                                           |
| ---------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| **Lifecycle debug**          | package `debug`, namespace `lobe-model-runtime:<provider>:<capability>` (`:chat`, `:generateObject`, `:error`, `:embeddings`, `:transcribe`…)                                                        | biến môi trường `DEBUG=lobe-model-runtime:*` (hoặc namespace cụ thể); disabled gần như no-op | metadata: model, số message/chunk, trạng thái lỗi, chuyển protocol — **không** gửi ra ngoài tiến trình                                                                                                                                                                                                             |
| **Raw payload/stream debug** | `params.debug.chatCompletion()` (mỗi provider tự nối env riêng, vd OpenRouter: `DEBUG_OPENROUTER_CHAT_COMPLETION === '1'`); helper `debugPayload`, `debugResponse`, `debugStream` dùng `console.log` | opt-in theo provider                                                                         | in nguyên request/response/raw SSE chunks — chứa prompt và output model nên chỉ dùng local. Stream được `tee()` thành bản production + bản debug để không cướp chunk                                                                                                                                               |
| **Production observability** | `@lobechat/observability-otel` (OpenTelemetry SDK: HTTP/PG/auto instrumentation, trace + metric OTLP export) và `providerDiagnostics` trong runtime                                                  | env `ENABLE_TELEMETRY` (dev cần thêm `ENABLE_TELEMETRY_IN_DEV`)                              | `providerDiagnostics` gắn vào `options.diagnostics`: lưu `providerRequest` (payload + sentAt), response headers allowlist (request-id, x-request-id, cf-ray…), bounded raw events/raw response (cap 128 event / 256KB), thống kê text/thinking/tool chars, timing, lỗi đã cắt ngắn. Không chứa API key/header auth |

Điểm thiết kế đáng học:

- **Log tách khỏi payload**: `log` chỉ nhận metadata; muốn xem body phải bật flag raw có chủ đích, tránh vô tình ghi prompt ra log production.
- **Namespace theo provider + capability**: bật đúng provider đang debug, không nhiễu provider khác.
- **Endpoint được desensitize** (`desensitizeUrl`) trước khi đưa vào lỗi/log (không lộ path/key trong URL).
- **Stream debug không tiêu thụ stream thật** nhờ `tee()`, và copy debug gom lỗi riêng (`catch(console.error)`) để không làm hỏng request.
- **Telemetry tách khỏi logging**: trace/metric đi OTel, diagnostics là dữ liệu request-scoped có giới hạn kích thước, không dựa vào log text để phân tích.
- **Lỗi cắt ngắn** (`MAX_DETAIL_LENGTH`/`MAX_RECORDED_ERROR_MESSAGE_LENGTH`) để tránh echo cả request/secret vào log.

Mera áp dụng mức gọn hơn: `core/debug.ts` dùng cùng package `debug` (namespace `mera-model-runtime:<provider>:<capability>`), `params.debug` mở raw dump qua `providerDebug()` (namespace `:raw`), raw stream dùng `tee()` và không log headers/API key; chưa mang OTel/providerDiagnostics vào runtime — để tầng server đảm nhiệm sau qua hooks/logger pino.
