import type { TokenUsage } from './common';

export type ChatRole = 'assistant' | 'system' | 'tool' | 'user';

export interface ChatToolCall {
  arguments: string;
  id: string;
  name: string;
}

export interface ChatMessage {
  content: string;
  role: ChatRole;
  /** Set on an assistant turn that requested tools. */
  toolCalls?: ChatToolCall[];
  /** Set on the tool turn that answers `toolCalls[i].id`. */
  toolCallId?: string;
}

export interface ChatToolDefinition {
  description?: string;
  /** JSON Schema for the arguments object. */
  name: string;
  parameters: Record<string, unknown>;
}

export interface ChatPayload {
  maxTokens?: number;
  messages: ChatMessage[];
  model: string;
  stop?: string[];
  temperature?: number;
  tools?: ChatToolDefinition[];
  topP?: number;
}

/** Provider tool-call deltas; the caller accumulates them by `index`. */
export interface ChatToolCallChunk {
  arguments?: string;
  id?: string;
  /** Position within one assistant turn, not across turns. */
  index: number;
  name?: string;
}

/**
 * The provider-neutral stream contract. Every provider is normalized to these
 * events, so the transport and the agent runtime never parse a vendor format.
 */
export type ChatStreamEvent =
  | { data: string; type: 'text' }
  | { data: string; type: 'reasoning' }
  | { data: ChatToolCallChunk[]; type: 'tool_calls' }
  | { data: TokenUsage; type: 'usage' }
  | { data: string | null; type: 'stop' };

/** Everything the wrapper can report once a chat stream has been consumed. */
export interface ChatFinish {
  finishReason: string | null;
  reasoning?: string;
  text: string;
  usage?: TokenUsage;
}
