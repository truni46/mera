import type { ReasoningEffort } from '@mera/types';
import type { AgentMessage } from './message';

export type { ReasoningEffort };
import type { TokenUsage } from './usage';

export interface LLMToolDefinition {
  name: string;
  description: string;
  /** JSON Schema for the arguments object. */
  parameters: Record<string, unknown>;
}

export type LLMToolChoice =
  'auto' | 'none' | 'required' | { type: 'function'; function: { name: string } };

export interface LLMResponseFormat {
  type: 'json_object' | 'json_schema';
  jsonSchema?: {
    name: string;
    schema: Record<string, unknown>;
    strict?: boolean;
  };
}

export interface LLMToolCallChunk {
  arguments?: string;
  /** Opaque provider metadata captured with the chunk and echoed back later. */
  extraContent?: Record<string, unknown>;
  id?: string;
  /** Position within one assistant turn, not across turns. */
  index: number;
  name?: string;
}

export type LLMStreamEvent =
  | { data: string; type: 'text' }
  | { data: string; type: 'reasoning' }
  | { data: LLMToolCallChunk[]; type: 'tool_calls' }
  | { data: TokenUsage; type: 'usage' }
  | { data: string | null; type: 'stop' };

export interface LLMRequest {
  messages: AgentMessage[];
  model?: string;
  provider?: string;
  tools?: LLMToolDefinition[];
  toolChoice?: LLMToolChoice;
  responseFormat?: LLMResponseFormat;
  temperature?: number;
  maxTokens?: number;
  topP?: number;
  reasoningEffort?: ReasoningEffort;
  thinkingBudget?: number;
  stop?: string[];
}
