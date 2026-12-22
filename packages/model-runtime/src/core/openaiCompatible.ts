import type { ProviderId } from '@mera/model-catalog';
import { errorFromResponse, RuntimeError, RuntimeErrorType } from '../errors';
import type { ErrorTypeOverrides } from '../errors';
import type {
  AIModelRuntime,
  AIModelRuntimeFactory,
  ChatMessage,
  ChatPayload,
  ChatStreamEvent,
  ChatToolChoice,
  ConstructorOptions,
  GenerateObjectPayload,
  GenerateObjectResult,
  ModelInfo,
  RequestOptions,
  RuntimeParams,
} from '../types';
import { debugPayload, debugResponseBody, runtimeDebug } from './debug';
import type { RuntimeDebugConfig } from './debug';
import { runGenerateObject } from './generateObject';
import type { GenerateObjectFactoryOptions } from './generateObject';
import { normalizeOpenAIStream } from './stream';

interface OpenAIModelEntry {
  created?: number;
  id?: string;
  owned_by?: string;
}

interface OpenAIModelListResponse {
  data?: OpenAIModelEntry[];
}

interface OpenAIMessage {
  content: string;
  role: string;
  tool_call_id?: string;
  tool_calls?: {
    extra_content?: Record<string, unknown>;
    function: { arguments: string; name: string };
    id: string;
    type: 'function';
  }[];
}

interface OpenAIResponseFormat {
  json_schema?: { name: string; schema: Record<string, unknown>; strict?: boolean };
  type: 'json_object' | 'json_schema';
}

interface OpenAITool {
  function: { description?: string; name: string; parameters: Record<string, unknown> };
  type: 'function';
}

/** The wire body for `POST /chat/completions`. Providers may reshape it in `handlePayload`. */
export interface OpenAIChatRequestBody {
  [key: string]: unknown;
  frequency_penalty?: number;
  max_tokens?: number;
  messages: OpenAIMessage[];
  model: string;
  presence_penalty?: number;
  reasoning_effort?: string;
  response_format?: OpenAIResponseFormat;
  stop?: string[];
  stream: true;
  stream_options?: { include_usage: true };
  temperature?: number;
  tool_choice?: ChatToolChoice;
  tools?: OpenAITool[];
  top_p?: number;
  user?: string;
}

const parseOpenAIModels = (body: OpenAIModelListResponse): ModelInfo[] =>
  (body.data ?? [])
    .filter((entry) => typeof entry.id === 'string' && entry.id !== '')
    .map((entry) => ({
      id: entry.id as string,
      ...(typeof entry.created === 'number' ? { created: entry.created } : {}),
      ...(typeof entry.owned_by === 'string' ? { ownedBy: entry.owned_by } : {}),
    }));

const toOpenAIMessages = (messages: ChatMessage[]): OpenAIMessage[] =>
  messages.map((message) => ({
    content: message.content,
    role: message.role,
    ...(message.toolCallId ? { tool_call_id: message.toolCallId } : {}),
    ...(message.toolCalls?.length
      ? {
          tool_calls: message.toolCalls.map((call) => ({
            ...(call.extraContent === undefined ? {} : { extra_content: call.extraContent }),
            function: { arguments: call.arguments, name: call.name },
            id: call.id,
            type: 'function' as const,
          })),
        }
      : {}),
  }));

const toOpenAIResponseFormat = (payload: ChatPayload): OpenAIResponseFormat | undefined => {
  if (payload.responseFormat === undefined) return undefined;

  const { jsonSchema, type } = payload.responseFormat;
  if (type === 'json_schema' && jsonSchema !== undefined) {
    return { json_schema: jsonSchema, type };
  }

  // A schema without its descriptor cannot be sent; fall back to plain JSON.
  return type === 'json_schema' ? undefined : { type };
};

interface BuildBodyOptions {
  includeUsage: boolean;
  user?: string;
}

/**
 * Builds the provider-neutral request body. Every field here is normalized from
 * the internal payload; unknown internal fields (`thinkingBudget`) never reach
 * the wire unless a provider maps them in `handlePayload`.
 */
const createOpenAIChatBody = (
  payload: ChatPayload,
  { includeUsage, user }: BuildBodyOptions,
): OpenAIChatRequestBody => {
  const responseFormat = toOpenAIResponseFormat(payload);

  return {
    messages: toOpenAIMessages(payload.messages),
    model: payload.model,
    stream: true,
    ...(includeUsage ? { stream_options: { include_usage: true as const } } : {}),
    ...(payload.frequencyPenalty !== undefined
      ? { frequency_penalty: payload.frequencyPenalty }
      : {}),
    ...(payload.maxTokens !== undefined ? { max_tokens: payload.maxTokens } : {}),
    ...(payload.presencePenalty !== undefined ? { presence_penalty: payload.presencePenalty } : {}),
    ...(payload.reasoningEffort !== undefined ? { reasoning_effort: payload.reasoningEffort } : {}),
    ...(payload.stop ? { stop: payload.stop } : {}),
    ...(payload.temperature !== undefined ? { temperature: payload.temperature } : {}),
    ...(payload.toolChoice !== undefined ? { tool_choice: payload.toolChoice } : {}),
    ...(payload.tools?.length
      ? {
          tools: payload.tools.map((tool) => ({
            function: {
              name: tool.name,
              parameters: tool.parameters,
              ...(tool.description ? { description: tool.description } : {}),
            },
            type: 'function' as const,
          })),
        }
      : {}),
    ...(payload.topP !== undefined ? { top_p: payload.topP } : {}),
    ...(user !== undefined ? { user } : {}),
    ...(responseFormat !== undefined ? { response_format: responseFormat } : {}),
  };
};

export interface OpenAICompatibleFactoryOptions {
  provider: ProviderId;
  /** Chat payload normalization and transport quirks. */
  chatCompletion?: {
    /**
     * The provider rejects `stream_options: { include_usage: true }`.
     * Usage then arrives only when the upstream chooses to send it.
     */
    excludeUsage?: boolean;
    /**
     * Last chance to normalize the body for one provider: drop a field it
     * rejects, rename a parameter, add a provider-only field. It receives the
     * already-built base body, and must return what will be serialized.
     */
    handlePayload?: (
      payload: ChatPayload,
      body: OpenAIChatRequestBody,
      options?: RequestOptions,
    ) => OpenAIChatRequestBody;
    /** The provider rejects the OpenAI `user` body field, so it is dropped. */
    noUserId?: boolean;
  };
  /** Client/transport options applied to every request from this provider. */
  constructorOptions?: ConstructorOptions;
  /**
   * Raw payload/stream debug switches. Off by default.
   *
   * SECURITY: raw dumps include prompts, headers-free bodies and model output;
   * enable only for local troubleshooting.
   */
  debug?: RuntimeDebugConfig;
  /** Provider-specific error classification overrides. */
  errorType?: ErrorTypeOverrides;
  /** Structured output behavior for this provider. */
  generateObject?: GenerateObjectFactoryOptions;
  /** Provider-specific model-list handling when it differs from OpenAI's. */
  models?: {
    /**
     * Read a provider's model list answer when it is richer than OpenAI's flat
     * `{ data: [{ id }] }`, e.g. OpenRouter's modalities and prices.
     */
    parse?: (body: unknown) => ModelInfo[];
    /** Adjust the provider's live model list, e.g. drop aggregator-only ids. */
    transform?: (models: ModelInfo[]) => ModelInfo[];
    /**
     * Enrich the live list with metadata from another endpoint (e.g. Ollama's
     * `/api/show` capabilities). Failures must return the list unchanged.
     */
    afterList?: (
      models: ModelInfo[],
      context: { endpoint: string; headers: Record<string, string>; signal?: AbortSignal },
    ) => Promise<ModelInfo[]>;
  };
}

/**
 * Factory for providers that speak the OpenAI wire format. Nearly every vendor
 * fits here; a provider with a different protocol gets its own factory
 * (`createAnthropicCompatibleRuntime` for the Messages API).
 */
export const createOpenAICompatibleRuntime = (
  factory: OpenAICompatibleFactoryOptions,
): AIModelRuntimeFactory => {
  return ({ apiKey, baseUrl }: RuntimeParams): AIModelRuntime => {
    const endpoint = baseUrl.replace(/\/+$/, '');
    const authHeaders: Record<string, string> = {
      'Content-Type': 'application/json',
      ...(apiKey ? { Authorization: `Bearer ${apiKey}` } : {}),
    };
    const headersFor = (options?: RequestOptions): Record<string, string> => ({
      ...authHeaders,
      ...factory.constructorOptions?.defaultHeaders,
      ...options?.headers,
    });

    const chatBodyFor = (payload: ChatPayload, options?: RequestOptions): OpenAIChatRequestBody => {
      const chatCompletion = factory.chatCompletion;
      const baseBody = createOpenAIChatBody(payload, {
        includeUsage: !chatCompletion?.excludeUsage,
        user: chatCompletion?.noUserId ? undefined : options?.user,
      });

      return chatCompletion?.handlePayload
        ? chatCompletion.handlePayload(payload, baseBody, options)
        : baseBody;
    };

    const chat = async (
      payload: ChatPayload,
      options: RequestOptions | undefined,
      capability: 'chat' | 'generateObject',
    ): Promise<AsyncIterable<ChatStreamEvent>> => {
      const log = runtimeDebug(factory.provider, capability);
      const errorLog = runtimeDebug(factory.provider, 'error');
      const debugRaw =
        capability === 'generateObject'
          ? (factory.debug?.generateObject?.() ?? false)
          : (factory.debug?.chatCompletion?.() ?? false);

      log('%s called model=%s messages=%d', capability, payload.model, payload.messages.length);

      const requestBody = chatBodyFor(payload, options);
      if (debugRaw) debugPayload(`${factory.provider} ${capability}`, requestBody);

      let response: Response;
      try {
        response = await fetch(`${endpoint}/chat/completions`, {
          body: JSON.stringify(requestBody),
          headers: headersFor(options),
          method: 'POST',
          signal: options?.signal,
        });
      } catch (error) {
        errorLog('network error calling "%s"', factory.provider);
        throw RuntimeError.create(
          RuntimeErrorType.ProviderUnavailable,
          `Network error calling "${factory.provider}"`,
          { cause: error, provider: factory.provider },
        );
      }

      if (!response.ok) {
        const error = await errorFromResponse(response, factory.provider, factory.errorType);
        errorLog('upstream error type=%s status=%d', error.type, response.status);
        throw error;
      }
      if (!response.body) {
        throw RuntimeError.create(
          RuntimeErrorType.ProviderError,
          `Provider "${factory.provider}" returned an empty body`,
          { provider: factory.provider },
        );
      }

      const body = debugRaw
        ? debugResponseBody(response.body, `${factory.provider} ${capability}`)
        : response.body;
      return normalizeOpenAIStream(body);
    };

    return {
      provider: factory.provider,

      chat: (payload, options) => chat(payload, options, 'chat'),

      generateObject<T = unknown>(
        payload: GenerateObjectPayload,
        options?: RequestOptions,
      ): Promise<GenerateObjectResult<T>> {
        return runGenerateObject(
          (request, requestOptions) => chat(request, requestOptions, 'generateObject'),
          factory.provider,
          payload,
          options,
          factory.generateObject,
        ) as Promise<GenerateObjectResult<T>>;
      },

      async listModels(options): Promise<ModelInfo[]> {
        let response: Response;
        try {
          response = await fetch(`${endpoint}/models`, {
            headers: headersFor(options),
            method: 'GET',
            signal: options?.signal,
          });
        } catch (error) {
          throw RuntimeError.create(
            RuntimeErrorType.ProviderUnavailable,
            `Network error listing models from "${factory.provider}"`,
            { cause: error, provider: factory.provider },
          );
        }

        if (!response.ok) {
          throw await errorFromResponse(response, factory.provider, factory.errorType);
        }

        const body: unknown = await response.json().catch(() => ({}));
        const parsed = factory.models?.parse
          ? factory.models.parse(body)
          : parseOpenAIModels(body as OpenAIModelListResponse);
        const transformed = factory.models?.transform ? factory.models.transform(parsed) : parsed;
        if (factory.models?.afterList === undefined) return transformed;
        return factory.models.afterList(transformed, {
          endpoint,
          headers: headersFor(options),
          ...(options?.signal === undefined ? {} : { signal: options.signal }),
        });
      },
    };
  };
};
