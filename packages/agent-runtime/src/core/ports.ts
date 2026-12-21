import type { Agent, AgentModelConfig } from './agent';
import type { AgentRuntimeContext, AgentStepResult, StepContext } from './context';
import type { AgentEvent } from './event';
import type {
  LLMRequest,
  LLMResponseFormat,
  LLMStreamEvent,
  LLMToolChoice,
  LLMToolDefinition,
} from './llm';
import type { AgentMessage, ToolCall, ToolCallRecord } from './message';
import type { AgentState } from './state';
import type { TokenUsage } from './usage';

export interface RuntimeOperationContext {
  operationId: string;
  conversationId?: string;
  metadata?: Record<string, unknown>;
}

export interface SubAgentParent {
  operationId: string;
  conversationId?: string;
  agentId?: string;
  agentName?: string;
  toolCallId: string;
}

export interface SubAgentRequest {
  task: string;
  agentId?: string;
  context?: string;
  /** 1 for a direct child of the root agent; deeper values are nested. */
  depth: number;
  parent: SubAgentParent;
}

export interface SubAgentResult {
  content: string;
  agentId?: string;
  steps?: number;
  toolCalls?: ToolCallRecord[];
}

/**
 * Host adapter that runs a child agent operation on behalf of a normal tool
 * call. The host owns model selection and state lineage; a child turn must set
 * `origin.depth` to `request.depth` so nested sub-agent tools reject calls past
 * their configured limit.
 */
export interface SubAgentTransport {
  execSubAgent(request: SubAgentRequest, context: ToolRunContext): Promise<SubAgentResult>;
}

export interface RuntimeTransports {
  llm: LLMTransport;
  tools?: ToolTransport;
  context?: ContextTransport;
  compression?: CompressionTransport;
  stream?: StreamTransport;
  subAgent?: SubAgentTransport;
}

/** Host-provided adapters for everything the pure runtime must not own. */
export interface AgentRuntimeHost {
  operation: RuntimeOperationContext;
  transports: RuntimeTransports;
  lifecycle?: LifecycleSink;
}

export interface LLMTraceInput {
  operationId: string;
  conversationId?: string;
  stepIndex: number;
  model?: string;
  provider?: string;
}

export interface LLMTraceOutput {
  usage?: TokenUsage;
  finishReason?: string | null;
  toolCallCount?: number;
}

/** Observability seam owned by the host; metadata only, never content. */
export interface LLMTrace {
  run<T>(task: () => Promise<T>): Promise<T>;
  onFirstChunk(): void;
  recordResult?(output: LLMTraceOutput): Promise<void> | void;
  close(error?: unknown): Promise<void> | void;
}

export interface LLMCallOptions {
  operationId: string;
  stepIndex: number;
  signal?: AbortSignal;
}

export interface LLMRetryPolicy {
  maxAttempts: number;
  shouldRetry?(error: unknown, attempt: number): boolean | Promise<boolean>;
  waitForRetry?(attempt: number, error: unknown): Promise<void> | void;
}

export interface LLMTransport {
  createTrace?(input: LLMTraceInput): LLMTrace;
  stream(request: LLMRequest, options?: LLMCallOptions): AsyncIterable<LLMStreamEvent>;
  retryPolicy?: LLMRetryPolicy;
}

export interface ContextAccounting {
  messageCount: number;
  estimatedTokens?: number;
  windowRatio?: number;
}

export interface ContextBuildInput {
  agent: Agent;
  state: AgentState;
  stepContext: StepContext;
}

export interface ContextBuildResult {
  messages: AgentMessage[];
  tools?: LLMToolDefinition[];
  modelConfig?: AgentModelConfig;
  toolChoice?: LLMToolChoice;
  responseFormat?: LLMResponseFormat;
  needsCompression?: boolean;
  accounting?: ContextAccounting;
}

/** Assembles the request sent to the model (prompts, history, memory, RAG). */
export interface ContextTransport {
  build(input: ContextBuildInput): Promise<ContextBuildResult> | ContextBuildResult;
}

export interface CompressionInput {
  state: AgentState;
  stepContext: StepContext;
}

export interface CompressionResult {
  messages: AgentMessage[];
  usage?: TokenUsage;
}

/** Auxiliary compression port; the host decides which model or tool performs it. */
export interface CompressionTransport {
  compress(input: CompressionInput): Promise<CompressionResult> | CompressionResult;
}

/** Real-time event sink (SSE, Redis, UI). Events are still returned by the step. */
export interface StreamTransport {
  publish(event: AgentEvent): Promise<void> | void;
}

export interface StepLifecycleInput {
  operationId: string;
  conversationId?: string;
  step: number;
  state: AgentState;
  context: AgentRuntimeContext;
}

export interface StepLifecycleEndInput extends StepLifecycleInput {
  result?: AgentStepResult;
  error?: unknown;
}

/** Host hooks for persistence and instrumentation; the core runtime stays pure. */
export interface LifecycleSink {
  onStepStart?(input: StepLifecycleInput): Promise<void> | void;
  onStepEnd?(input: StepLifecycleEndInput): Promise<void> | void;
  onEvent?(event: AgentEvent, state: AgentState): Promise<void> | void;
}

export interface ToolRunContext {
  operationId: string;
  conversationId?: string;
  state: AgentState;
  stepContext: StepContext;
  signal?: AbortSignal;
}

export type ToolRunStatus = 'completed' | 'pending';

export interface ToolRunResult {
  output: string;
  error: boolean;
  /** Async tools return "pending" and resume later via runtime.resumeAsyncTool. */
  status?: ToolRunStatus;
  /** Set false when retrying the same failure is pointless (for example an unknown tool). */
  retryable?: boolean;
}

export interface ToolRetryPolicy {
  maxAttempts: number;
  shouldRetry?(error: unknown, attempt: number, call: ToolCall): boolean | Promise<boolean>;
  waitForRetry?(attempt: number, error: unknown, call: ToolCall): Promise<void> | void;
}

export interface ToolTransport {
  run(call: ToolCall, context: ToolRunContext): Promise<ToolRunResult> | ToolRunResult;
  retryPolicy?: ToolRetryPolicy;
}
