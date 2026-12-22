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
      extra_content?: { google?: { thought?: boolean } };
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
  const THOUGHT_OPEN = '<thought>';
  const THOUGHT_CLOSE = '</thought>';
  let inThought = false;
  let thoughtMode: 'flag' | 'tag' | null = null;

  for await (const payload of readSsePayloads(body)) {
    const chunk = parseChunk(payload);
    if (!chunk) continue;

    const choice = chunk.choices?.[0];
    const delta = choice?.delta;

    const reasoning = delta?.reasoning_content ?? delta?.reasoning;
    if (reasoning) {
      yield { data: reasoning, type: 'reasoning' };
    }

    let content = typeof delta?.content === 'string' ? delta.content : '';
    if (content !== '') {
      // Gemini OpenAI-compatible thought summaries arrive in `content`, flagged
      // by `extra_content.google.thought`; older responses wrap them in tags.
      const flagged = delta?.extra_content?.google?.thought === true;
      if (flagged) {
        inThought = true;
        thoughtMode = 'flag';
      } else if (inThought && thoughtMode === 'flag') {
        inThought = false;
        thoughtMode = null;
        if (content.startsWith(THOUGHT_CLOSE)) content = content.slice(THOUGHT_CLOSE.length);
      }

      while (content !== '') {
        if (inThought) {
          if (content.startsWith(THOUGHT_OPEN)) content = content.slice(THOUGHT_OPEN.length);
          const close = content.indexOf(THOUGHT_CLOSE);
          if (close >= 0) {
            const part = content.slice(0, close);
            if (part !== '') yield { data: part, type: 'reasoning' };
            content = content.slice(close + THOUGHT_CLOSE.length);
            inThought = false;
            thoughtMode = null;
            continue;
          }
          if (content !== '') {
            yield { data: content, type: 'reasoning' };
            content = '';
          }
          continue;
        }

        if (content.startsWith(THOUGHT_OPEN)) {
          content = content.slice(THOUGHT_OPEN.length);
          inThought = true;
          thoughtMode = 'tag';
          continue;
        }

        yield { data: content, type: 'text' };
        content = '';
      }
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
