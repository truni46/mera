import { z } from 'zod';

/**
 * Content block types an agent message can carry, mirroring LibreChat's
 * `ContentTypes` enum (`@librechat/agents`). Only the blocks a single agent
 * produces are listed; provider-reasoning and summary blocks arrive with the
 * multi-agent work.
 */
export enum ContentTypes {
  TEXT = 'text',
  IMAGE_URL = 'image_url',
  THINK = 'think',
  TOOL_CALL = 'tool_call',
  TOOL_RESULT = 'tool_result',
}

export interface TextPart {
  type: ContentTypes.TEXT;
  text: string;
}

export interface ImagePart {
  type: ContentTypes.IMAGE_URL;
  image_url: { url: string };
}

export interface ThinkPart {
  type: ContentTypes.THINK;
  think: string;
}

export interface ToolCallPart {
  type: ContentTypes.TOOL_CALL;
  id: string;
  name: string;
  args: Record<string, unknown>;
}

export interface ToolResultPart {
  type: ContentTypes.TOOL_RESULT;
  toolCallId: string;
  name?: string;
  content: string;
}

export type MessagePart = TextPart | ImagePart | ThinkPart | ToolCallPart | ToolResultPart;

export const messagePartSchema: z.ZodType<MessagePart> = z.discriminatedUnion('type', [
  z.object({ type: z.literal(ContentTypes.TEXT), text: z.string() }),
  z.object({
    type: z.literal(ContentTypes.IMAGE_URL),
    image_url: z.object({ url: z.string() }),
  }),
  z.object({ type: z.literal(ContentTypes.THINK), think: z.string() }),
  z.object({
    type: z.literal(ContentTypes.TOOL_CALL),
    id: z.string(),
    name: z.string(),
    args: z.record(z.string(), z.unknown()),
  }),
  z.object({
    type: z.literal(ContentTypes.TOOL_RESULT),
    toolCallId: z.string(),
    name: z.string().optional(),
    content: z.string(),
  }),
]);

/**
 * One turn of conversation as the runtime consumes it. `content` is either
 * plain text or a list of parts, so a history loaded from storage and a
 * tool-augmented turn share one shape.
 */
export interface AgentMessage {
  role: 'user' | 'assistant' | 'system' | 'tool';
  content: string | MessagePart[];
  toolCallId?: string;
  name?: string;
}

export const agentMessageSchema = z.object({
  role: z.enum(['user', 'assistant', 'system', 'tool']),
  content: z.union([z.string(), z.array(messagePartSchema)]),
  toolCallId: z.string().optional(),
  name: z.string().optional(),
});

/** A tool call paired with the output it produced, as reported to the host. */
export interface ToolCallRecord {
  id: string;
  name: string;
  args: Record<string, unknown>;
  output: string;
  error: boolean;
}

/** A retrieved knowledge chunk surfaced to the client as a citation source. */
export interface KnowledgeSource {
  filename: string;
  pageIndex: number | null;
  score: number;
}

/** The typed event stream a run emits, consumed by the SSE endpoint. */
export type AgentEvent =
  | { type: 'step'; steps: number }
  | { type: 'text'; text: string }
  | { type: 'reasoning'; text: string }
  | { type: 'tool_call'; call: ToolCallRecord }
  | { type: 'tool_result'; call: ToolCallRecord }
  | {
      type: 'done';
      content: string;
      steps: number;
      toolCalls: ToolCallRecord[];
      sources?: KnowledgeSource[];
    };
