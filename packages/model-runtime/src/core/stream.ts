import type { ChatStreamEvent, ChatToolCallChunk, TokenUsage } from '../types';

interface OpenAIUsage {
  completion_tokens?: number;
  completion_tokens_details?: { reasoning_tokens?: number };
  prompt_tokens?: number;
  prompt_tokens_details?: { cached_tokens?: number };
  total_tokens?: number;
}

interface OpenAIChunk {
  choices?: {
    delta?: {
      content?: string | null;
      reasoning?: string | null;
      reasoning_content?: string | null;
      tool_calls?: {
        extra_content?: Record<string, unknown>;
        function?: { arguments?: string; name?: string };
        id?: string;
        index?: number;
      }[];
    };
    finish_reason?: string | null;
  }[];
  usage?: OpenAIUsage | null;
}

const toTokenUsage = (usage: OpenAIUsage): TokenUsage => ({
  cachedInputTokens: usage.prompt_tokens_details?.cached_tokens,
  inputTokens: usage.prompt_tokens ?? 0,
  outputTokens: usage.completion_tokens ?? 0,
  reasoningTokens: usage.completion_tokens_details?.reasoning_tokens,
  totalTokens: usage.total_tokens ?? 0,
});

const toToolCallChunks = (
  toolCalls: NonNullable<NonNullable<OpenAIChunk['choices']>[number]['delta']>['tool_calls'],
): ChatToolCallChunk[] =>
  (toolCalls ?? []).map((call, position) => ({
    arguments: call.function?.arguments,
    ...(call.extra_content === undefined ? {} : { extraContent: call.extra_content }),
    id: call.id,
    index: call.index ?? position,
    name: call.function?.name,
  }));

const parseChunk = (payload: string): OpenAIChunk | undefined => {
  try {
    return JSON.parse(payload) as OpenAIChunk;
  } catch {
    // Some upstreams emit keepalive or partial lines; a chunk we cannot read is
    // dropped rather than failing the whole stream.
    return undefined;
  }
};

/** Yields the JSON payload of each `data:` line, skipping comments and `[DONE]`. */
export async function* readSsePayloads(body: ReadableStream<Uint8Array>): AsyncGenerator<string> {
  const reader = body.getReader();
  const decoder = new TextDecoder();
  let buffer = '';

  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;

      buffer += decoder.decode(value, { stream: true });

      let newline = buffer.indexOf('\n');
      while (newline !== -1) {
        const line = buffer.slice(0, newline).trim();
        buffer = buffer.slice(newline + 1);

        if (line.startsWith('data:')) {
          const data = line.slice('data:'.length).trim();
          if (data && data !== '[DONE]') yield data;
        }

        newline = buffer.indexOf('\n');
      }
    }
  } finally {
    reader.releaseLock();
  }
}

/**
 * Turns an OpenAI-compatible SSE body into the provider-neutral event stream.
 * Tool-call deltas are forwarded raw: ordering and accumulation belong to the
 * caller that knows the conversation.
 */
export async function* normalizeOpenAIStream(
  body: ReadableStream<Uint8Array>,
): AsyncGenerator<ChatStreamEvent> {
  for await (const payload of readSsePayloads(body)) {
    const chunk = parseChunk(payload);
    if (!chunk) continue;

    const choice = chunk.choices?.[0];
    const delta = choice?.delta;

    const reasoning = delta?.reasoning_content ?? delta?.reasoning;
    if (reasoning) {
      yield { data: reasoning, type: 'reasoning' };
    }
    if (delta?.content) {
      yield { data: delta.content, type: 'text' };
    }
    if (delta?.tool_calls?.length) {
      yield { data: toToolCallChunks(delta.tool_calls), type: 'tool_calls' };
    }
    if (chunk.usage) {
      yield { data: toTokenUsage(chunk.usage), type: 'usage' };
    }
    if (choice?.finish_reason) {
      yield { data: choice.finish_reason, type: 'stop' };
    }
  }
}
