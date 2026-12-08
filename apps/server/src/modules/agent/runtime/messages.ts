import {
  AIMessage,
  HumanMessage,
  SystemMessage,
  ToolMessage,
  type BaseMessage,
} from '@langchain/core/messages';
import { ContentTypes, type AgentMessage, type MessagePart } from './types';

type ContentBlock =
  { type: 'text'; text: string } | { type: 'image_url'; image_url: { url: string } };

/** Text and image parts become provider content blocks; tool blocks are lifted out. */
function contentBlocks(parts: MessagePart[]): string | ContentBlock[] {
  const nonText = parts.some((part) => part.type !== ContentTypes.TEXT);
  if (!nonText) {
    return parts
      .filter((part): part is Extract<MessagePart, { type: ContentTypes.TEXT }> => {
        return part.type === ContentTypes.TEXT;
      })
      .map((part) => part.text)
      .join('');
  }

  const blocks: ContentBlock[] = [];
  for (const part of parts) {
    if (part.type === ContentTypes.TEXT) blocks.push({ type: 'text', text: part.text });
    else if (part.type === ContentTypes.IMAGE_URL) {
      blocks.push({ type: 'image_url', image_url: { url: part.image_url.url } });
    }
  }
  return blocks;
}

function assistantFromParts(parts: MessagePart[]): AIMessage {
  const text = contentBlocks(parts.filter((part) => part.type !== ContentTypes.TOOL_CALL));
  const think = parts
    .filter((part): part is Extract<MessagePart, { type: ContentTypes.THINK }> => {
      return part.type === ContentTypes.THINK;
    })
    .map((part) => part.think)
    .join('');
  const toolCalls = parts
    .filter((part): part is Extract<MessagePart, { type: ContentTypes.TOOL_CALL }> => {
      return part.type === ContentTypes.TOOL_CALL;
    })
    .map((part) => ({ id: part.id, name: part.name, args: part.args, type: 'tool_call' as const }));

  return new AIMessage({
    content: text,
    tool_calls: toolCalls,
    ...(think === '' ? {} : { additional_kwargs: { reasoning_content: think } }),
  });
}

function toolResultsFromParts(message: AgentMessage, parts: MessagePart[]): ToolMessage[] {
  const results = parts.filter(
    (part): part is Extract<MessagePart, { type: ContentTypes.TOOL_RESULT }> => {
      return part.type === ContentTypes.TOOL_RESULT;
    },
  );
  return results.map(
    (part) =>
      new ToolMessage({
        content: part.content,
        tool_call_id: part.toolCallId,
        name: part.name ?? message.name,
      }),
  );
}

/** Converts one stored message to the LangChain message(s) it represents. */
export function toLangChainMessages(message: AgentMessage): BaseMessage[] {
  if (typeof message.content === 'string') {
    if (message.role === 'assistant') return [new AIMessage(message.content)];
    if (message.role === 'system') return [new SystemMessage(message.content)];
    if (message.role === 'tool') {
      return [
        new ToolMessage({
          content: message.content,
          tool_call_id: message.toolCallId ?? '',
          name: message.name,
        }),
      ];
    }
    return [new HumanMessage(message.content)];
  }

  if (message.role === 'assistant') return [assistantFromParts(message.content)];
  if (message.role === 'tool') return toolResultsFromParts(message, message.content);
  if (message.role === 'system') return [new SystemMessage(contentBlocks(message.content))];
  return [new HumanMessage(contentBlocks(message.content))];
}

/**
 * Assembles the message list for a turn: optional system prompt, the
 * conversation so far, then the new user input.
 */
export function formatAgentMessages(
  systemPrompt: string | undefined,
  history: AgentMessage[],
  input: string,
): BaseMessage[] {
  const messages: BaseMessage[] = [];
  if (systemPrompt !== undefined && systemPrompt !== '')
    messages.push(new SystemMessage(systemPrompt));
  for (const message of history) messages.push(...toLangChainMessages(message));
  messages.push(new HumanMessage(input));
  return messages;
}
