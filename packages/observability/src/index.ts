export { context, metrics, propagation, SpanKind, SpanStatusCode, trace } from '@opentelemetry/api';
export type { Attributes, Context, Span } from '@opentelemetry/api';
export { withDbSpan } from './db';
export { errorType, startAgentSpan, startLlmSpan, withToolSpan } from './gen-ai';
export { runInSpanContext, startHttpServerSpan } from './http';
export { initObservability, type ObservabilityInitOptions } from './init';
export type {
  AgentSpanContext,
  AgentSpanHandle,
  LlmGenerationResult,
  LlmSpanContext,
  LlmSpanHandle,
  LlmUsage,
  ObservabilityConfig,
  ObservabilityHandle,
  ToolSpanContext,
} from './types';
