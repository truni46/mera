import type { TokenUsage } from './common';

export type ChatRole = 'assistant' | 'system' | 'tool' | 'user';

export interface ChatToolCall {
  arguments: string;
  /** Opaque provider metadata echoed back on the next turn (e.g. Gemini thought signatures). */
  extraContent?: Record<string, unknown>;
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

/**
 * Provider-neutral tool choice. Providers translate it to their own shape;
 * Anthropic's `required` is its `any`, for example.
 */
export type ChatToolChoice =
  'auto' | 'none' | 'required' | { function: { name: string }; type: 'function' };

/** Provider-neutral output constraint. Providers that lack JSON mode may ignore it. */
export interface ChatResponseFormat {
  /** `json_object` asks for any JSON; `json_schema` enforces a specific schema. */
  type: 'json_object' | 'json_schema';
  /** Required when `type` is `json_schema`. */
  jsonSchema?: {
    name: string;
    schema: Record<string, unknown>;
    strict?: boolean;
  };
}

/**
 * How much reasoning the caller wants. This is an intent, not a wire field:
 * OpenAI sends `reasoning_effort`, Anthropic maps it to a thinking budget.
 */
export type ReasoningEffort = 'minimal' | 'low' | 'medium' | 'high';

/**
 * The request body shared by every chat provider. Fields stay provider-neutral:
 * vendor names (`enable_thinking`, `reasoning`, `thinking`) belong to the
 * provider's `handlePayload`, never to callers.
 */
export interface ChatPayload {
  frequencyPenalty?: number;
  maxTokens?: number;
  messages: ChatMessage[];
  model: string;
  presencePenalty?: number;
  reasoningEffort?: ReasoningEffort;
  responseFormat?: ChatResponseFormat;
  stop?: string[];
  temperature?: number;
  /** Token budget for providers that expose an explicit thinking budget. */
  thinkingBudget?: number;
  toolChoice?: ChatToolChoice;
  tools?: ChatToolDefinition[];
  topP?: number;
}

/** Provider tool-call deltas; the caller accumulates them by `index`. */
export interface ChatToolCallChunk {
  arguments?: string;
  /** Opaque provider metadata captured with the chunk and echoed back later. */
  extraContent?: Record<string, unknown>;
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
