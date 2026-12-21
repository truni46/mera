/**
 * Content block types an agent message can carry. Only the blocks a single
 * agent produces are listed; provider-reasoning and summary blocks arrive with
 * the multi-agent work.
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
  /** Opaque provider metadata echoed back with the tool call on later turns. */
  extraContent?: Record<string, unknown>;
}

export interface ToolResultPart {
  type: ContentTypes.TOOL_RESULT;
  toolCallId: string;
  name?: string;
  content: string;
  isError?: boolean;
}

export type MessagePart = TextPart | ImagePart | ThinkPart | ToolCallPart | ToolResultPart;

/**
 * One turn of conversation as the runtime consumes it. `content` is either
 * plain text or a list of parts, so a stored history and a tool-augmented turn
 * share one shape.
 */
export interface AgentMessage {
  role: 'user' | 'assistant' | 'system' | 'tool';
  content: string | MessagePart[];
  toolCallId?: string;
  name?: string;
  isError?: boolean;
}

export interface ToolCall {
  id: string;
  name: string;
  args: Record<string, unknown>;
  /** Opaque provider metadata captured from the model response. */
  extraContent?: Record<string, unknown>;
}

/** A tool call paired with the output it produced. */
export interface ToolCallRecord extends ToolCall {
  output: string;
  error: boolean;
  /** Number of attempts made when a tool retry policy retried the call. */
  attempts?: number;
}

/** A result supplied by the host when an async tool finishes. */
export interface AsyncToolResult {
  id: string;
  output: string;
  error?: boolean;
}

/** A tool call the agent refused to run, with the reason shown to the model. */
export interface BlockedToolCall {
  call: ToolCall;
  reason: string;
}

/** A retrieved knowledge chunk surfaced to the client as a citation source. */
export interface KnowledgeSource {
  filename: string;
  pageIndex: number | null;
  score: number;
}
