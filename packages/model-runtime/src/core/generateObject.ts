import { RuntimeError, RuntimeErrorType } from '../errors';
import type {
  ChatPayload,
  ChatStreamEvent,
  GenerateObjectPayload,
  GenerateObjectResult,
  RequestOptions,
  TokenUsage,
} from '../types';
import { runtimeDebug } from './debug';

export interface GenerateObjectFactoryOptions {
  /** Transform the JSON Schema before it is sent to the provider. */
  handleSchema?: (schema: Record<string, unknown>) => Record<string, unknown>;
  /** Last chance to normalize the chat payload used for structured output. */
  handlePayload?: (
    payload: GenerateObjectPayload,
    request: ChatPayload,
    options?: RequestOptions,
  ) => ChatPayload;
  /** Force schema through a tool call for providers that reject `json_schema`. */
  useToolsCalling?: boolean;
}

type ChatInvoker = (
  payload: ChatPayload,
  options?: RequestOptions,
) => Promise<AsyncIterable<ChatStreamEvent>>;

interface RequestWithMode {
  mode: 'json_schema' | 'tools';
  request: ChatPayload;
  toolName: string;
}

const TOOL_DESCRIPTION = 'Generate structured output according to the provided schema';

const structuredOutputError = (provider: string, reason: string): RuntimeError =>
  RuntimeError.create(
    RuntimeErrorType.ProviderError,
    `Invalid structured output from "${provider}": ${reason}`,
    { provider },
  );

/** Parses JSON, tolerating a single Markdown fence around model text. */
const parseJsonText = (value: string): unknown => {
  const text = value.trim();
  if (text === '') throw new Error('empty response');

  try {
    return JSON.parse(text) as unknown;
  } catch {
    const fences = [...text.matchAll(/^[ \t]*```([^\r\n]*)\r?$/gm)];
    const opening = fences[0];
    const closing = fences[1];

    const openingLabel = opening?.[1];
    const closingLabel = closing?.[1];

    if (
      fences.length === 2 &&
      opening !== undefined &&
      closing !== undefined &&
      openingLabel !== undefined &&
      closingLabel !== undefined &&
      ['', 'json'].includes(openingLabel.trim().toLowerCase()) &&
      closingLabel.trim() === ''
    ) {
      const contents = text.slice(opening.index + opening[0].length, closing.index);
      return JSON.parse(contents) as unknown;
    }

    throw new Error('invalid JSON');
  }
};

const createRequest = (
  payload: GenerateObjectPayload,
  options: RequestOptions | undefined,
  config: GenerateObjectFactoryOptions | undefined,
  useToolsCalling: boolean,
): RequestWithMode => {
  const schema = config?.handleSchema ? config.handleSchema(payload.schema) : payload.schema;
  const description =
    typeof schema.description === 'string' && schema.description !== ''
      ? schema.description
      : TOOL_DESCRIPTION;

  let request: ChatPayload = {
    messages: payload.messages,
    model: payload.model,
    ...(payload.temperature !== undefined ? { temperature: payload.temperature } : {}),
    ...(useToolsCalling
      ? {
          toolChoice: { function: { name: payload.name }, type: 'function' },
          tools: [{ description, name: payload.name, parameters: schema }],
        }
      : {
          responseFormat: {
            jsonSchema: {
              name: payload.name,
              schema,
              ...(payload.strict !== undefined ? { strict: payload.strict } : {}),
            },
            type: 'json_schema',
          },
        }),
  };

  if (config?.handlePayload) {
    request = config.handlePayload(payload, request, options);
  }

  return {
    mode: useToolsCalling ? 'tools' : 'json_schema',
    request,
    toolName: payload.name,
  };
};

interface CollectedToolCall {
  arguments: string;
  name?: string;
}

const collectResponse = async (
  stream: AsyncIterable<ChatStreamEvent>,
  mode: RequestWithMode['mode'],
  toolName: string,
  provider: string,
): Promise<{ object: unknown; usage?: TokenUsage }> => {
  let text = '';
  let usage: TokenUsage | undefined;
  const calls = new Map<number, CollectedToolCall>();

  for await (const event of stream) {
    switch (event.type) {
      case 'text':
        text += event.data;
        break;
      case 'usage':
        usage = event.data;
        break;
      case 'tool_calls':
        for (const chunk of event.data) {
          const current = calls.get(chunk.index) ?? { arguments: '' };
          if (chunk.name !== undefined) current.name = chunk.name;
          if (chunk.arguments !== undefined) current.arguments += chunk.arguments;
          calls.set(chunk.index, current);
        }
        break;
      default:
        break;
    }
  }

  let object: unknown;
  if (mode === 'tools') {
    const candidates = [...calls.values()];
    const selected = candidates.find((call) => call.name === toolName) ?? candidates[0];
    if (selected === undefined) {
      throw structuredOutputError(provider, 'no tool call returned');
    }

    try {
      object = parseJsonText(selected.arguments);
    } catch {
      // Never attach model output to the error; it can contain private data.
      throw structuredOutputError(provider, 'invalid JSON in tool arguments');
    }
  } else {
    try {
      object = parseJsonText(text);
    } catch {
      throw structuredOutputError(provider, 'invalid JSON response text');
    }
  }

  return { object, ...(usage !== undefined ? { usage } : {}) };
};

/** Detects provider rejections of `response_format: { type: 'json_schema' }`. */
export const isResponseFormatUnsupportedError = (error: unknown): boolean => {
  if (!(error instanceof RuntimeError)) return false;

  const message = [error.message, error.detail]
    .filter((value): value is string => typeof value === 'string' && value !== '')
    .join('\n');

  return /(?:response_format|json_schema)[\s\S]*?(?:unavailable|not\s+support)/i.test(message);
};

/**
 * Runs structured generation over the provider's chat implementation. The
 * schema path uses `response_format`; providers that reject it fall back once
 * to a forced tool call. Anthropic always uses the tool-call path.
 */
export const runGenerateObject = async (
  chat: ChatInvoker,
  provider: string,
  payload: GenerateObjectPayload,
  options: RequestOptions | undefined,
  config?: GenerateObjectFactoryOptions,
): Promise<GenerateObjectResult> => {
  const log = runtimeDebug(provider, 'generateObject');
  log(
    'generateObject model=%s mode=%s',
    payload.model,
    config?.useToolsCalling === true ? 'tools' : 'json_schema',
  );

  const attempt = async (useToolsCalling: boolean): Promise<GenerateObjectResult> => {
    const { mode, request, toolName } = createRequest(payload, options, config, useToolsCalling);
    const stream = await chat(request, options);
    const result = await collectResponse(stream, mode, toolName, provider);

    if (result.usage !== undefined) await options?.onUsage?.(result.usage);

    return result;
  };

  try {
    return await attempt(config?.useToolsCalling === true);
  } catch (error) {
    if (config?.useToolsCalling !== true && isResponseFormatUnsupportedError(error)) {
      log('provider rejected json_schema response_format, retrying via tool calling');
      return await attempt(true);
    }
    throw error;
  }
};
