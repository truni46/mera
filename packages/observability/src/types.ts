import type { Context } from '@opentelemetry/api';

/** Runtime configuration parsed by `@mera/config`. Observability is opt-in. */
export interface ObservabilityConfig {
  enabled: boolean;
  service: {
    name: string;
    version: string;
    environment: string;
  };
  signals: {
    traces: boolean;
    metrics: boolean;
    logs: boolean;
  };
  endpoints: {
    traces: string;
    metrics: string;
    logs: string;
  };
  headers: Record<string, string>;
  sampleRatio: number;
}

export interface ObservabilityHandle {
  readonly enabled: boolean;
  /** Trace/span ids to add to pino lines while a span is active. */
  traceContext(): Record<string, string>;
  /** Forwards one parsed pino log record to OTel Logs (metadata-only). */
  log(record: Record<string, unknown>): void;
  shutdown(): Promise<void>;
}

export interface LlmUsage {
  cachedInputTokens?: number;
  inputTokens?: number;
  outputTokens?: number;
  reasoningTokens?: number;
  totalTokens?: number;
}

export interface LlmGenerationResult {
  costUsd?: number;
  finishReason?: string | null;
  usage?: LlmUsage;
}

/** Metadata passed to LLM spans; never includes prompt or completion content. */
export interface LlmSpanContext {
  agentId?: string;
  conversationId?: string;
  model: string;
  operation?: string;
  provider?: string;
  stream?: boolean;
}

export interface LlmSpanHandle {
  /** Context with this LLM span active, for child spans. */
  readonly context: Context;
  /** Records the first streamed token time once. */
  recordFirstToken(): void;
  end(result?: LlmGenerationResult): void;
  fail(error: unknown): void;
}

export interface AgentSpanContext {
  agentId?: string;
  conversationId?: string;
  model?: string;
  provider?: string;
}

export interface AgentSpanHandle {
  readonly context: Context;
  setSteps(steps: number): void;
  end(result?: { steps?: number; toolCalls?: number }): void;
  fail(error: unknown): void;
}

export interface ToolSpanContext {
  agentId?: string;
  conversationId?: string;
  parentContext?: Context;
}
