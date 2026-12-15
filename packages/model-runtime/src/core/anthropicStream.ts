import { RuntimeError, RuntimeErrorType } from '../errors';
import type { ChatStreamEvent, ChatToolCallChunk } from '../types';
import { readSsePayloads } from './stream';

interface AnthropicUsage {
  cache_creation_input_tokens?: number;
  cache_read_input_tokens?: number;
  input_tokens?: number;
  output_tokens?: number;
}

interface AnthropicEvent {
  content_block?: { id?: string; name?: string; text?: string; type?: string };
  delta?: {
    partial_json?: string;
    stop_reason?: string | null;
    text?: string;
    thinking?: string;
    type?: string;
  };
  error?: { message?: string; type?: string };
  index?: number;
  message?: { usage?: AnthropicUsage };
  type: string;
  usage?: AnthropicUsage;
}

const parseEvent = (payload: string): AnthropicEvent | undefined => {
  try {
    return JSON.parse(payload) as AnthropicEvent;
  } catch {
    // Keepalive or partial lines are dropped rather than failing the stream.
    return undefined;
  }
};

/**
 * Turns an Anthropic Messages API SSE body into the provider-neutral event
 * stream. Tool-call deltas are forwarded raw: ordering and accumulation belong
 * to the caller that knows the conversation.
 */
export async function* normalizeAnthropicStream(
  body: ReadableStream<Uint8Array>,
  provider: string,
  bizErrorType: RuntimeErrorType = RuntimeErrorType.ProviderError,
): AsyncGenerator<ChatStreamEvent> {
  let inputTokens = 0;
  let cachedInputTokens = 0;
  let outputTokens = 0;
  let stopReason: string | null = null;
  let usageEmitted = false;

  const emitUsage = function* (): Generator<ChatStreamEvent> {
    if (usageEmitted || (inputTokens === 0 && outputTokens === 0)) return;
    usageEmitted = true;

    yield {
      data: {
        ...(cachedInputTokens > 0 ? { cachedInputTokens } : {}),
        inputTokens,
        outputTokens,
        totalTokens: inputTokens + outputTokens,
      },
      type: 'usage',
    };
  };

  for await (const payload of readSsePayloads(body)) {
    const event = parseEvent(payload);
    if (!event) continue;

    switch (event.type) {
      case 'message_start': {
        const usage = event.message?.usage;
        if (usage) {
          // Anthropic reports non-cached input separately from both cache buckets.
          inputTokens =
            (usage.input_tokens ?? 0) +
            (usage.cache_read_input_tokens ?? 0) +
            (usage.cache_creation_input_tokens ?? 0);
          cachedInputTokens = usage.cache_read_input_tokens ?? 0;
        }
        break;
      }

      case 'content_block_start': {
        const block = event.content_block;
        if (block?.type === 'text' && block.text) {
          yield { data: block.text, type: 'text' };
        } else if (block?.type === 'tool_use') {
          const chunk: ChatToolCallChunk = {
            index: event.index ?? 0,
            ...(block.id !== undefined ? { id: block.id } : {}),
            ...(block.name !== undefined ? { name: block.name } : {}),
          };
          yield { data: [chunk], type: 'tool_calls' };
        }
        break;
      }

      case 'content_block_delta': {
        const delta = event.delta;
        if (delta?.type === 'text_delta' && delta.text) {
          yield { data: delta.text, type: 'text' };
        } else if (delta?.type === 'thinking_delta' && delta.thinking) {
          yield { data: delta.thinking, type: 'reasoning' };
        } else if (delta?.type === 'input_json_delta' && delta.partial_json !== undefined) {
          yield {
            data: [{ arguments: delta.partial_json, index: event.index ?? 0 }],
            type: 'tool_calls',
          };
        }
        break;
      }

      case 'message_delta': {
        if (event.usage?.output_tokens !== undefined) {
          outputTokens = event.usage.output_tokens;
        }
        if (event.delta?.stop_reason !== undefined) {
          stopReason = event.delta.stop_reason;
          yield { data: stopReason, type: 'stop' };
          yield* emitUsage();
        }
        break;
      }

      case 'message_stop': {
        yield* emitUsage();
        break;
      }

      case 'error': {
        throw RuntimeError.create(
          bizErrorType,
          event.error?.message ?? `Provider "${provider}" streamed an error`,
          { provider },
        );
      }

      default:
        break;
    }
  }

  if (stopReason === null) {
    // A stream that ends without a reason is treated as a clean stop, matching
    // the OpenAI normalizer which does not fail on a missing finish_reason.
    yield { data: null, type: 'stop' };
  }
  yield* emitUsage();
}
