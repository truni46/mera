import { ContentTypes } from './message';
import type { AgentMessage, MessagePart, ToolCall, ToolCallPart } from './message';

export function textFromMessage(message: AgentMessage | undefined): string {
  if (message === undefined) return '';
  if (typeof message.content === 'string') return message.content;
  return message.content
    .filter((part): part is Extract<MessagePart, { type: ContentTypes.TEXT }> => {
      return part.type === ContentTypes.TEXT;
    })
    .map((part) => part.text)
    .join('');
}

export function toolCallPartsFromMessage(message: AgentMessage | undefined): ToolCallPart[] {
  if (message === undefined || typeof message.content === 'string') return [];
  return message.content.filter(
    (part): part is ToolCallPart => part.type === ContentTypes.TOOL_CALL,
  );
}

export function getToolCalls(message: AgentMessage | undefined): ToolCall[] {
  return toolCallPartsFromMessage(message).map((part) => ({
    id: part.id,
    name: part.name,
    args: part.args,
  }));
}

export function lastAssistantMessage(messages: readonly AgentMessage[]): AgentMessage | undefined {
  for (let index = messages.length - 1; index >= 0; index -= 1) {
    const message = messages[index];
    if (message?.role === 'assistant') return message;
  }
  return undefined;
}

export function buildAssistantMessage(input: {
  text: string;
  reasoning?: string;
  toolCalls?: readonly ToolCall[];
}): AgentMessage {
  const reasoning = input.reasoning ?? '';
  const toolCalls = input.toolCalls ?? [];
  if (reasoning === '' && toolCalls.length === 0) {
    return { role: 'assistant', content: input.text };
  }

  const parts: MessagePart[] = [];
  if (reasoning !== '') parts.push({ type: ContentTypes.THINK, think: reasoning });
  if (input.text !== '') parts.push({ type: ContentTypes.TEXT, text: input.text });
  for (const call of toolCalls) {
    parts.push({
      type: ContentTypes.TOOL_CALL,
      id: call.id,
      name: call.name,
      args: call.args,
      ...(call.extraContent === undefined ? {} : { extraContent: call.extraContent }),
    });
  }
  return { role: 'assistant', content: parts };
}

export function toolResultMessage(call: ToolCall, output: string, error: boolean): AgentMessage {
  return {
    role: 'tool',
    content: output,
    toolCallId: call.id,
    name: call.name,
    ...(error ? { isError: true } : {}),
  };
}

/** Assembles messages for a new turn: system prompt, history, then user input. */
export function formatAgentMessages(
  systemPrompt: string | undefined,
  history: readonly AgentMessage[],
  input: string,
): AgentMessage[] {
  const messages: AgentMessage[] = [];
  if (systemPrompt !== undefined && systemPrompt !== '') {
    messages.push({ role: 'system', content: systemPrompt });
  }
  for (const message of history) messages.push({ ...message });
  messages.push({ role: 'user', content: input });
  return messages;
}

/** Parses streamed tool-call arguments, falling back to an empty object. */
export function parseToolArguments(raw: string): Record<string, unknown> {
  if (raw.trim() === '') return {};
  try {
    const parsed: unknown = JSON.parse(raw);
    if (parsed !== null && typeof parsed === 'object' && !Array.isArray(parsed)) {
      return parsed as Record<string, unknown>;
    }
    return {};
  } catch {
    console.warn('[agent-runtime] failed to parse tool arguments');
    return {};
  }
}
