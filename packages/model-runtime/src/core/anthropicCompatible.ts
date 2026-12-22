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
  ReasoningEffort,
  RequestOptions,
  RuntimeParams,
} from '../types';
import { normalizeAnthropicStream } from './anthropicStream';
import { debugPayload, debugResponseBody, runtimeDebug } from './debug';
import type { RuntimeDebugConfig } from './debug';
import { runGenerateObject } from './generateObject';
import type { GenerateObjectFactoryOptions } from './generateObject';

const ANTHROPIC_VERSION = '2023-06-01';
const DEFAULT_MAX_TOKENS = 4096;

interface AnthropicTextBlock {
  text: string;
  type: 'text';
}

interface AnthropicToolUseBlock {
  id: string;
  input: unknown;
  name: string;
  type: 'tool_use';
}

interface AnthropicToolResultBlock {
  content: string;
  tool_use_id: string;
  type: 'tool_result';
}

type AnthropicContent =
  string | (AnthropicTextBlock | AnthropicToolUseBlock | AnthropicToolResultBlock)[];

interface AnthropicMessage {
  content: AnthropicContent;
  role: 'assistant' | 'user';
}

interface AnthropicTool {
  description?: string;
  input_schema: Record<string, unknown>;
  name: string;
}

interface AnthropicToolChoice {
  name?: string;
  type: 'auto' | 'any' | 'none' | 'tool';
}

/** The wire body for `POST /v1/messages`. */
export interface AnthropicChatRequestBody {
  [key: string]: unknown;
  max_tokens: number;
  messages: AnthropicMessage[];
  metadata?: { user_id: string };
  model: string;
  output_config?: { effort: string };
  stop_sequences?: string[];
  stream: true;
  system?: string;
  temperature?: number;
  thinking?:
    { budget_tokens: number; type: 'enabled' } | { type: 'adaptive' } | { type: 'disabled' };
  tool_choice?: AnthropicToolChoice;
  tools?: AnthropicTool[];
  top_p?: number;
}

const parseToolArguments = (value: string): unknown => {
  try {
    return JSON.parse(value) as unknown;
  } catch {
    // A malformed history entry must not fail the next turn; send no arguments.
    return {};
  }
};

const toAnthropicToolChoice = (choice: ChatToolChoice): AnthropicToolChoice => {
  if (typeof choice === 'object') return { name: choice.function.name, type: 'tool' };
  if (choice === 'required') return { type: 'any' };
  return { type: choice };
};

const toContentBlocks = (message: ChatMessage) => {
  const blocks: (AnthropicTextBlock | AnthropicToolUseBlock | AnthropicToolResultBlock)[] = [];

  if (message.role === 'tool') {
    blocks.push({
      content: message.content,
      tool_use_id: message.toolCallId ?? '',
      type: 'tool_result',
    });
    return blocks;
  }

  if (message.content !== '' || !message.toolCalls?.length) {
    blocks.push({ text: message.content === '' ? ' ' : message.content, type: 'text' });
  }

  for (const call of message.toolCalls ?? []) {
    blocks.push({
      id: call.id,
      input: parseToolArguments(call.arguments),
      name: call.name,
      type: 'tool_use',
    });
  }

  return blocks;
};

const toAnthropicMessages = (
  messages: ChatMessage[],
): { messages: AnthropicMessage[]; system?: string } => {
  const system = messages
    .filter((message) => message.role === 'system')
    .map((message) => message.content)
    .filter((content) => content !== '')
    .join('\n\n');

  const converted: AnthropicMessage[] = [];
  for (const message of messages) {
    if (message.role === 'system') continue;

    const role: AnthropicMessage['role'] = message.role === 'assistant' ? 'assistant' : 'user';
    const blocks = toContentBlocks(message);
    if (blocks.length === 0) continue;

    // The Messages API requires alternating turns; merge adjacent same-role
    // messages (e.g. a tool result followed by another user message).
    const previous = converted.at(-1);
    if (previous?.role === role && Array.isArray(previous.content)) {
      previous.content = [...previous.content, ...blocks];
    } else {
      converted.push({ content: blocks, role });
    }
  }

  return { messages: converted, system: system === '' ? undefined : system };
};

/**
 * Claude 4.6+ and the 5 family use adaptive thinking; earlier 4.x models only
 * support manual extended thinking with `budget_tokens`.
 */
const usesAdaptiveThinking = (model: string): boolean => {
  const match = /claude-[a-z]+-(\d+)(?:-(\d+))?/i.exec(model);
  if (match === null) return false;
  const major = Number(match[1]);
  const minor = match[2] === undefined ? 0 : Number(match[2]);
  return major > 4 || (major === 4 && minor >= 6);
};

const supportsOutputEffort = (model: string): boolean =>
  usesAdaptiveThinking(model) || /claude-opus-4-5/i.test(model);

const thinkingBudgetFor = (effort: ReasoningEffort): number | undefined => {
  switch (effort) {
    case 'minimal':
    case 'low':
      return 1024;
    case 'medium':
      return 4096;
    case 'high':
      return 8192;
    case 'xhigh':
      return 12288;
    case 'max':
      return 16384;
    case 'none':
      return undefined;
  }
};

/**
 * Builds a Messages API body from the provider-neutral payload. Anthropic
 * requires `max_tokens`, so the factory supplies the provider default.
 */
const createAnthropicChatBody = (
  payload: ChatPayload,
  defaultMaxTokens: number = DEFAULT_MAX_TOKENS,
): AnthropicChatRequestBody => {
  const { messages, system } = toAnthropicMessages(payload.messages);
  const effort = payload.reasoningEffort;
  const disabled = effort === 'none';
  const adaptive = usesAdaptiveThinking(payload.model);
  const explicitBudget =
    payload.thinkingBudget !== undefined && payload.thinkingBudget > 0
      ? payload.thinkingBudget
      : undefined;
  const budget =
    disabled || adaptive
      ? undefined
      : (explicitBudget ?? (effort === undefined ? undefined : thinkingBudgetFor(effort)));
  const thinking = adaptive
    ? disabled
      ? { type: 'disabled' as const }
      : effort !== undefined
        ? { type: 'adaptive' as const }
        : undefined
    : budget !== undefined
      ? { budget_tokens: budget, type: 'enabled' as const }
      : undefined;
  const outputEffort =
    !disabled && effort !== undefined && supportsOutputEffort(payload.model)
      ? effort === 'minimal'
        ? 'low'
        : effort
      : undefined;
  // Thinking tokens share the output budget, so leave room for the reply.
  const requestedMaxTokens = payload.maxTokens ?? defaultMaxTokens;
  const maxTokens =
    budget === undefined ? requestedMaxTokens : Math.max(requestedMaxTokens, budget + 1024);

  return {
    max_tokens: maxTokens,
    messages,
    model: payload.model,
    stream: true,
    ...(system !== undefined ? { system } : {}),
    // Extended thinking rejects sampling overrides, so they are omitted while it is on.
    // Anthropic's temperature range is 0-1; the internal payload follows OpenAI's 0-2.
    ...(thinking === undefined && payload.temperature !== undefined
      ? { temperature: Math.min(payload.temperature, 1) }
      : {}),
    ...(thinking === undefined && payload.topP !== undefined ? { top_p: payload.topP } : {}),
    ...(payload.stop ? { stop_sequences: payload.stop } : {}),
    ...(thinking !== undefined ? { thinking } : {}),
    ...(outputEffort !== undefined ? { output_config: { effort: outputEffort } } : {}),
    ...(payload.tools?.length
      ? {
          tools: payload.tools.map((tool) => ({
            name: tool.name,
            input_schema: tool.parameters,
            ...(tool.description ? { description: tool.description } : {}),
          })),
        }
      : {}),
    ...(payload.toolChoice !== undefined && payload.tools?.length
      ? { tool_choice: toAnthropicToolChoice(payload.toolChoice) }
      : {}),
  };
};

interface AnthropicModelEntry {
  created_at?: string;
  display_name?: string;
  id?: string;
}

const parseAnthropicModels = (body: unknown): ModelInfo[] => {
  const data = (body as { data?: AnthropicModelEntry[] }).data;
  if (!Array.isArray(data)) return [];

  return data.flatMap((entry) => {
    if (typeof entry.id !== 'string' || entry.id === '') return [];

    const created = entry.created_at === undefined ? undefined : Date.parse(entry.created_at);
    return [
      {
        id: entry.id,
        ...(created === undefined || Number.isNaN(created)
          ? {}
          : { created: Math.floor(created / 1000) }),
        ...(entry.created_at === undefined ? {} : { releasedAt: entry.created_at.slice(0, 10) }),
        ...(entry.display_name === undefined ? {} : { displayName: entry.display_name }),
      },
    ];
  });
};

export interface AnthropicCompatibleFactoryOptions {
  provider: ProviderId;
  /** Messages payload defaults and normalization. */
  chatCompletion?: {
    /** The Messages API requires `max_tokens`; this fills it when the caller omits one. */
    defaultMaxTokens?: number;
    /** Last chance to normalize the Messages body for one provider. */
    handlePayload?: (
      payload: ChatPayload,
      body: AnthropicChatRequestBody,
      options?: RequestOptions,
    ) => AnthropicChatRequestBody;
  };
  /** Client/transport options applied to every request from this provider. */
  constructorOptions?: ConstructorOptions;
  /**
   * Raw payload/stream debug switches. Off by default.
   *
   * SECURITY: raw dumps include prompts and model output; enable only for local
   * troubleshooting.
   */
  debug?: RuntimeDebugConfig;
  /** Provider-specific error classification overrides. */
  errorType?: ErrorTypeOverrides;
  /** Structured output behavior; Anthropic always uses the tool-call path. */
  generateObject?: GenerateObjectFactoryOptions;
  /** Read a provider's model list when it differs from Anthropic's shape. */
  models?: {
    parse?: (body: unknown) => ModelInfo[];
  };
}

/**
 * Factory for providers that speak the Anthropic Messages API: Anthropic
 * itself, plus DeepSeek/MiniMax/Moonshot/Kimi's Anthropic-compatible routes.
 */
export const createAnthropicCompatibleRuntime = (
  factory: AnthropicCompatibleFactoryOptions,
): AIModelRuntimeFactory => {
  return ({ apiKey, baseUrl }: RuntimeParams): AIModelRuntime => {
    const endpoint = baseUrl.replace(/\/+$/, '');
    const v1 = endpoint.endsWith('/v1') ? endpoint : `${endpoint}/v1`;
    const headersFor = (options?: RequestOptions): Record<string, string> => ({
      'anthropic-version': ANTHROPIC_VERSION,
      'content-type': 'application/json',
      ...(apiKey ? { 'x-api-key': apiKey } : {}),
      ...factory.constructorOptions?.defaultHeaders,
      ...options?.headers,
    });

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

      const chatCompletion = factory.chatCompletion;
      const baseBody = createAnthropicChatBody(
        payload,
        chatCompletion?.defaultMaxTokens ?? DEFAULT_MAX_TOKENS,
      );
      // Anthropic accepts a stable caller id under metadata; it is never a top-level body field.
      const body =
        options?.user === undefined
          ? baseBody
          : { ...baseBody, metadata: { user_id: options.user } };
      const requestBody = chatCompletion?.handlePayload
        ? chatCompletion.handlePayload(payload, body, options)
        : body;

      if (debugRaw) debugPayload(`${factory.provider} ${capability}`, requestBody);

      let response: Response;
      try {
        response = await fetch(`${v1}/messages`, {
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

      const responseBody = debugRaw
        ? debugResponseBody(response.body, `${factory.provider} ${capability}`)
        : response.body;
      return normalizeAnthropicStream(responseBody, factory.provider, factory.errorType?.bizError);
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
          { ...factory.generateObject, useToolsCalling: true },
        ) as Promise<GenerateObjectResult<T>>;
      },

      async listModels(options): Promise<ModelInfo[]> {
        let response: Response;
        try {
          response = await fetch(`${v1}/models`, {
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
        return factory.models?.parse ? factory.models.parse(body) : parseAnthropicModels(body);
      },
    };
  };
};
