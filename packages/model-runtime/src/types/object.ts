import type { ChatMessage } from './chat';
import type { TokenUsage } from './common';

export interface GenerateObjectPayload {
  messages: ChatMessage[];
  model: string;
  /** Providers that require a schema name (OpenAI) use this. */
  name: string;
  /** JSON Schema the output must satisfy. */
  schema: Record<string, unknown>;
  /** Ask the provider to enforce the schema instead of only suggesting it. */
  strict?: boolean;
  temperature?: number;
}

export interface GenerateObjectResult<T = unknown> {
  object: T;
  usage?: TokenUsage;
}
