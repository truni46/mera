import { ContentTypes } from '@mera/agent-runtime';
import type {
  AgentMessage,
  LLMRequest,
  LLMResponseFormat,
  LLMStreamEvent,
  LLMToolChoice,
  LLMToolDefinition,
  LLMTransport,
  MessagePart,
} from '@mera/agent-runtime';
import { RuntimeError, RuntimeErrorType } from '@mera/model-runtime';
import type {
  ChatMessage,
  ChatPayload,
  ChatResponseFormat,
  ChatStreamEvent,
  ChatToolChoice,
  ChatToolDefinition,
  ModelRuntime,
} from '@mera/model-runtime';
import type { Context } from '@mera/observability';
import { createLlmTrace } from './telemetry';

function textFromParts(parts: readonly MessagePart[]): string {
  let text = '';
  for (const part of parts) {
    if (part.type === ContentTypes.TEXT) text += part.text;
  }
  return text;
}

function toChatMessage(message: AgentMessage): ChatMessage[] {
  if (typeof message.content === 'string') {
    if (message.role === 'tool') {
      return [
        {
          role: 'tool',
          content: message.content,
          ...(message.toolCallId === undefined ? {} : { toolCallId: message.toolCallId }),
        },
      ];
    }
    return [{ role: message.role, content: message.content }];
  }

  if (message.role === 'assistant') {
    const toolCalls: NonNullable<ChatMessage['toolCalls']> = [];
    for (const part of message.content) {
      if (part.type === ContentTypes.TOOL_CALL) {
        toolCalls.push({
          id: part.id,
          name: part.name,
          arguments: JSON.stringify(part.args),
          ...(part.extraContent === undefined ? {} : { extraContent: part.extraContent }),
        });
      }
    }
    return [
      {
        role: 'assistant',
        content: textFromParts(message.content),
        ...(toolCalls.length === 0 ? {} : { toolCalls }),
      },
    ];
  }

  if (message.role === 'tool') {
    const results: ChatMessage[] = [];
    for (const part of message.content) {
      if (part.type === ContentTypes.TOOL_RESULT) {
        results.push({
          role: 'tool',
          content: part.content,
          toolCallId: part.toolCallId,
        });
      }
    }
    if (results.length > 0) return results;
    return [
      {
        role: 'tool',
        content: textFromParts(message.content),
        ...(message.toolCallId === undefined ? {} : { toolCallId: message.toolCallId }),
      },
    ];
  }

  return [{ role: message.role, content: textFromParts(message.content) }];
}

export function toChatMessages(messages: readonly AgentMessage[]): ChatMessage[] {
  const out: ChatMessage[] = [];
  for (const message of messages) out.push(...toChatMessage(message));
  return out;
}

function toChatTool(tool: LLMToolDefinition): ChatToolDefinition {
  return {
    description: tool.description,
    name: tool.name,
    parameters: tool.parameters,
  };
}

function toChatToolChoice(choice: LLMToolChoice): ChatToolChoice {
  if (typeof choice === 'string') return choice;
  return { function: { name: choice.function.name }, type: 'function' };
}

function toChatResponseFormat(format: LLMResponseFormat): ChatResponseFormat {
  return {
    type: format.type,
    ...(format.jsonSchema === undefined ? {} : { jsonSchema: format.jsonSchema }),
  };
}

export function toChatPayload(request: LLMRequest, defaultModel: string): ChatPayload {
  return {
    messages: toChatMessages(request.messages),
    model: request.model ?? defaultModel,
    ...(request.tools === undefined || request.tools.length === 0
      ? {}
      : { tools: request.tools.map(toChatTool) }),
    ...(request.toolChoice === undefined ? {} : { toolChoice: toChatToolChoice(request.toolChoice) }),
    ...(request.responseFormat === undefined
      ? {}
      : { responseFormat: toChatResponseFormat(request.responseFormat) }),
    ...(request.temperature === undefined ? {} : { temperature: request.temperature }),
    ...(request.maxTokens === undefined ? {} : { maxTokens: request.maxTokens }),
    ...(request.topP === undefined ? {} : { topP: request.topP }),
    ...(request.reasoningEffort === undefined ? {} : { reasoningEffort: request.reasoningEffort }),
    ...(request.thinkingBudget === undefined ? {} : { thinkingBudget: request.thinkingBudget }),
    ...(request.stop === undefined ? {} : { stop: [...request.stop] }),
  };
}

function toLlmStreamEvent(event: ChatStreamEvent): LLMStreamEvent {
  switch (event.type) {
    case 'text':
      return { data: event.data, type: 'text' };
    case 'reasoning':
      return { data: event.data, type: 'reasoning' };
    case 'tool_calls':
      return {
        data: event.data.map((chunk) => ({ ...chunk })),
        type: 'tool_calls',
      };
    case 'usage':
      return { data: event.data, type: 'usage' };
    case 'stop':
      return { data: event.data, type: 'stop' };
  }
}

export interface ModelRuntimeLlmOptions {
  runtime: ModelRuntime;
  model: string;
  provider?: string;
  agentId?: string;
  conversationId?: string;
  parentContext?: Context;
}

const LLM_RETRY_ATTEMPTS = 3;
const RETRY_BASE_DELAY_MS = 250;

function delay(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export function isRetryableLlmError(error: unknown): boolean {
  if (!(error instanceof RuntimeError)) return false;
  return (
    error.type === RuntimeErrorType.RateLimit ||
    error.type === RuntimeErrorType.ProviderUnavailable ||
    error.type === RuntimeErrorType.ProviderError
  );
}

export function createModelRuntimeLlmTransport(options: ModelRuntimeLlmOptions): LLMTransport {
  return {
    createTrace: (input) =>
      createLlmTrace(input, {
        ...(options.agentId === undefined ? {} : { agentId: options.agentId }),
        ...(options.conversationId === undefined ? {} : { conversationId: options.conversationId }),
        model: options.model,
        ...(options.provider === undefined ? {} : { provider: options.provider }),
        ...(options.parentContext === undefined ? {} : { parentContext: options.parentContext }),
      }),
    async *stream(request, callOptions): AsyncGenerator<LLMStreamEvent> {
      const payload = toChatPayload(request, options.model);
      const events = await options.runtime.chat(payload, {
        ...(callOptions?.signal === undefined ? {} : { signal: callOptions.signal }),
      });
      for await (const event of events) {
        yield toLlmStreamEvent(event);
      }
    },
    retryPolicy: {
      maxAttempts: LLM_RETRY_ATTEMPTS,
      shouldRetry: (error) => isRetryableLlmError(error),
      waitForRetry: async (attempt) => {
        await delay(RETRY_BASE_DELAY_MS * 2 ** Math.max(0, attempt - 1));
      },
    },
  };
}
