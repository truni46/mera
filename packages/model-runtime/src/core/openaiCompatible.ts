import type { ProviderId } from '@mera/model-catalog';
import { createGenericEmbeddingClient } from '../embeddings';
import { errorFromResponse, RuntimeError, RuntimeErrorType } from '../errors';
import type {
  AIModelRuntime,
  AIModelRuntimeFactory,
  ChatMessage,
  ChatPayload,
  EmbedResult,
  ModelInfo,
  RuntimeParams,
} from '../types';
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
  tool_calls?: { function: { arguments: string; name: string }; id: string; type: 'function' }[];
}

interface OpenAIRequestBody {
  max_tokens?: number;
  messages: OpenAIMessage[];
  model: string;
  stop?: string[];
  stream: true;
  stream_options: { include_usage: true };
  temperature?: number;
  tools?: {
    function: { description?: string; name: string; parameters: Record<string, unknown> };
    type: 'function';
  }[];
  top_p?: number;
}

const parseOpenAIModels = (body: OpenAIModelListResponse): ModelInfo[] =>
  (body.data ?? [])
    .filter((entry) => typeof entry.id === 'string' && entry.id !== '')
    .map((entry) => ({
      id: entry.id as string,
      ...(typeof entry.created === 'number' ? { created: entry.created } : {}),
      ...(typeof entry.owned_by === 'string' ? { ownedBy: entry.owned_by } : {}),
    }));

export interface OpenAICompatibleFactoryOptions {
  provider: ProviderId;
  /**
   * Last chance to adapt the body for one provider (drop a field it rejects,
   * rename a parameter...). Everything else is shared.
   */
  transformChatBody?: (body: OpenAIRequestBody) => OpenAIRequestBody;
  /**
   * Read a provider's model list answer when it is richer than OpenAI's flat
   * `{ data: [{ id }] }`, e.g. OpenRouter's modalities and prices.
   */
  parseModels?: (body: unknown) => ModelInfo[];
  /** Adjust the provider's live model list, e.g. drop aggregator-only ids. */
  transformModelList?: (models: ModelInfo[]) => ModelInfo[];
}

const toOpenAIMessages = (messages: ChatMessage[]): OpenAIMessage[] =>
  messages.map((message) => ({
    content: message.content,
    role: message.role,
    ...(message.toolCallId ? { tool_call_id: message.toolCallId } : {}),
    ...(message.toolCalls?.length
      ? {
          tool_calls: message.toolCalls.map((call) => ({
            function: { arguments: call.arguments, name: call.name },
            id: call.id,
            type: 'function' as const,
          })),
        }
      : {}),
  }));

const toChatBody = (payload: ChatPayload): OpenAIRequestBody => ({
  messages: toOpenAIMessages(payload.messages),
  model: payload.model,
  stream: true,
  stream_options: { include_usage: true },
  ...(payload.maxTokens !== undefined ? { max_tokens: payload.maxTokens } : {}),
  ...(payload.stop ? { stop: payload.stop } : {}),
  ...(payload.temperature !== undefined ? { temperature: payload.temperature } : {}),
  ...(payload.topP !== undefined ? { top_p: payload.topP } : {}),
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
});

/**
 * Factory for providers that speak the OpenAI wire format. Nearly every vendor
 * fits here; a provider with a different protocol gets its own factory.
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

    return {
      provider: factory.provider,

      async chat(payload, options) {
        const body = toChatBody(payload);
        const requestBody = factory.transformChatBody ? factory.transformChatBody(body) : body;

        let response: Response;
        try {
          response = await fetch(`${endpoint}/chat/completions`, {
            body: JSON.stringify(requestBody),
            headers: { ...authHeaders, ...options?.headers },
            method: 'POST',
            signal: options?.signal,
          });
        } catch (error) {
          throw RuntimeError.create(
            RuntimeErrorType.ProviderUnavailable,
            `Network error calling "${factory.provider}"`,
            { cause: error, provider: factory.provider },
          );
        }

        if (!response.ok) throw await errorFromResponse(response, factory.provider);
        if (!response.body) {
          throw RuntimeError.create(
            RuntimeErrorType.ProviderError,
            `Provider "${factory.provider}" returned an empty body`,
            { provider: factory.provider },
          );
        }

        return normalizeOpenAIStream(response.body);
      },

      async embed(payload): Promise<EmbedResult> {
        const client = createGenericEmbeddingClient({
          apiKey,
          baseUrl: endpoint,
          model: payload.model,
        });

        try {
          return { embeddings: await client.embed(payload.input) };
        } catch (error) {
          throw RuntimeError.create(
            RuntimeErrorType.ProviderError,
            `Embedding request to "${factory.provider}" failed`,
            { cause: error, provider: factory.provider },
          );
        }
      },

      async listModels(options): Promise<ModelInfo[]> {
        let response: Response;
        try {
          response = await fetch(`${endpoint}/models`, {
            headers: { ...authHeaders, ...options?.headers },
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

        if (!response.ok) throw await errorFromResponse(response, factory.provider);

        const body: unknown = await response.json().catch(() => ({}));
        const models = factory.parseModels
          ? factory.parseModels(body)
          : parseOpenAIModels(body as OpenAIModelListResponse);

        return factory.transformModelList ? factory.transformModelList(models) : models;
      },
    };
  };
};
