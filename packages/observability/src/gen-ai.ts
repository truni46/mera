import {
  context,
  metrics,
  SpanKind,
  SpanStatusCode,
  trace,
  type Attributes,
  type Context,
  type Span,
} from '@opentelemetry/api';
import type {
  AgentSpanContext,
  AgentSpanHandle,
  LlmGenerationResult,
  LlmSpanContext,
  LlmSpanHandle,
  LlmUsage,
  ToolSpanContext,
} from './types';

const ATTR = {
  operation: 'gen_ai.operation.name',
  provider: 'gen_ai.provider.name',
  requestModel: 'gen_ai.request.model',
  requestStream: 'gen_ai.request.stream',
  conversationId: 'gen_ai.conversation.id',
  agentId: 'gen_ai.agent.id',
  agentName: 'gen_ai.agent.name',
  toolName: 'gen_ai.tool.name',
  toolType: 'gen_ai.tool.type',
  usageInput: 'gen_ai.usage.input_tokens',
  usageOutput: 'gen_ai.usage.output_tokens',
  usageCacheRead: 'gen_ai.usage.cache_read.input_tokens',
  usageReasoning: 'gen_ai.usage.reasoning.output_tokens',
  finishReasons: 'gen_ai.response.finish_reasons',
  timeToFirstChunk: 'gen_ai.response.time_to_first_chunk',
  sessionId: 'langfuse.session.id',
  costUsd: 'mera.llm.cost_usd',
  tokensPerSecond: 'mera.llm.tokens_per_second',
  agentSteps: 'mera.agent.steps',
  agentToolCalls: 'mera.agent.tool_calls',
  toolSuccess: 'mera.tool.success',
  errorType: 'error.type',
} as const;

interface LlmInstruments {
  agentDuration: ReturnType<ReturnType<typeof metrics.getMeter>['createHistogram']>;
  cost: ReturnType<ReturnType<typeof metrics.getMeter>['createHistogram']>;
  operationDuration: ReturnType<ReturnType<typeof metrics.getMeter>['createHistogram']>;
  tokenUsage: ReturnType<ReturnType<typeof metrics.getMeter>['createHistogram']>;
  tokensPerSecond: ReturnType<ReturnType<typeof metrics.getMeter>['createHistogram']>;
  toolDuration: ReturnType<ReturnType<typeof metrics.getMeter>['createHistogram']>;
  ttft: ReturnType<ReturnType<typeof metrics.getMeter>['createHistogram']>;
}

let instruments: LlmInstruments | undefined;

function getInstruments(): LlmInstruments {
  if (instruments !== undefined) return instruments;
  const meter = metrics.getMeter('mera-llm');
  instruments = {
    agentDuration: meter.createHistogram('mera.agent.turn.duration', {
      description: 'Duration of one agent turn in seconds',
      unit: 's',
    }),
    cost: meter.createHistogram('mera.llm.cost_usd', {
      description: 'Estimated LLM request cost in USD',
      unit: 'USD',
    }),
    operationDuration: meter.createHistogram('gen_ai.client.operation.duration', {
      description: 'Duration of LLM requests in seconds',
      unit: 's',
    }),
    tokenUsage: meter.createHistogram('gen_ai.client.token.usage', {
      description: 'Token usage per LLM request',
      unit: '{token}',
    }),
    tokensPerSecond: meter.createHistogram('mera.llm.tokens_per_second', {
      description: 'Output token throughput in tokens per second',
      unit: 'token/s',
    }),
    toolDuration: meter.createHistogram('mera.agent.tool.duration', {
      description: 'Duration of one tool execution in seconds',
      unit: 's',
    }),
    ttft: meter.createHistogram('mera.llm.time_to_first_token', {
      description: 'Time to first streamed token in seconds',
      unit: 's',
    }),
  };
  return instruments;
}

export function errorType(error: unknown): string {
  if (error instanceof Error) return error.name === '' ? 'Error' : error.name;
  const record =
    error !== null && typeof error === 'object' ? (error as Record<string, unknown>) : undefined;
  const type = record?.type ?? record?.code;
  return typeof type === 'string' && type !== '' ? type : 'Error';
}

function sessionAttributes(conversationId: string | undefined): Attributes {
  if (conversationId === undefined || conversationId === '') return {};
  return {
    [ATTR.conversationId]: conversationId,
    [ATTR.sessionId]: conversationId,
  };
}

function metricAttributes(ctx: {
  model?: string;
  operation?: string;
  provider?: string;
}): Attributes {
  return {
    provider: ctx.provider ?? 'unknown',
    model: ctx.model ?? 'unknown',
    operation: ctx.operation ?? 'chat',
  };
}

/** Starts a metadata-only client span for one LLM call. */
export function startLlmSpan(ctx: LlmSpanContext, parentContext?: Context): LlmSpanHandle {
  const operation = ctx.operation ?? 'chat';
  const parent = parentContext ?? context.active();
  const attributes: Attributes = {
    [ATTR.operation]: operation,
    [ATTR.requestModel]: ctx.model,
    ...(ctx.provider === undefined ? {} : { [ATTR.provider]: ctx.provider }),
    ...(ctx.stream === undefined ? {} : { [ATTR.requestStream]: ctx.stream }),
    ...(ctx.agentId === undefined ? {} : { [ATTR.agentId]: ctx.agentId }),
    ...sessionAttributes(ctx.conversationId),
  };
  const span = trace
    .getTracer('mera-llm')
    .startSpan(`${operation} ${ctx.model}`, { kind: SpanKind.CLIENT, attributes }, parent);
  const activeContext = trace.setSpan(parent, span);
  const startedAt = performance.now();
  const baseMetricAttrs = metricAttributes({ ...ctx, operation });
  let firstTokenSeconds: number | undefined;
  let ended = false;

  const endOk = (result: LlmGenerationResult): void => {
    const durationSeconds = (performance.now() - startedAt) / 1000;
    const usage = result.usage;
    if (usage !== undefined) {
      const usageAttrs: [string, number | undefined][] = [
        [ATTR.usageInput, usage.inputTokens],
        [ATTR.usageOutput, usage.outputTokens],
        [ATTR.usageCacheRead, usage.cachedInputTokens],
        [ATTR.usageReasoning, usage.reasoningTokens],
      ];
      for (const [attribute, value] of usageAttrs) {
        if (value !== undefined && Number.isFinite(value)) span.setAttribute(attribute, value);
      }

      const instrument = getInstruments();
      if (usage.inputTokens !== undefined) {
        instrument.tokenUsage.record(usage.inputTokens, {
          ...baseMetricAttrs,
          token_type: 'input',
        });
      }
      if (usage.outputTokens !== undefined) {
        instrument.tokenUsage.record(usage.outputTokens, {
          ...baseMetricAttrs,
          token_type: 'output',
        });
      }
      if (usage.cachedInputTokens !== undefined) {
        instrument.tokenUsage.record(usage.cachedInputTokens, {
          ...baseMetricAttrs,
          token_type: 'cache_read',
        });
      }
      if (usage.reasoningTokens !== undefined) {
        instrument.tokenUsage.record(usage.reasoningTokens, {
          ...baseMetricAttrs,
          token_type: 'reasoning',
        });
      }
    }

    if (result.finishReason !== undefined && result.finishReason !== null) {
      span.setAttribute(ATTR.finishReasons, [result.finishReason]);
    }

    const instrument = getInstruments();
    instrument.operationDuration.record(durationSeconds, { ...baseMetricAttrs, status: 'ok' });

    if (usage?.outputTokens !== undefined) {
      const generationSeconds =
        firstTokenSeconds !== undefined && durationSeconds > firstTokenSeconds
          ? durationSeconds - firstTokenSeconds
          : durationSeconds;
      if (generationSeconds > 0) {
        const rate = usage.outputTokens / generationSeconds;
        span.setAttribute(ATTR.tokensPerSecond, Math.round(rate * 100) / 100);
        instrument.tokensPerSecond.record(rate, baseMetricAttrs);
      }
    }

    if (result.costUsd !== undefined && Number.isFinite(result.costUsd)) {
      span.setAttribute(ATTR.costUsd, result.costUsd);
      instrument.cost.record(result.costUsd, baseMetricAttrs);
    }

    span.setStatus({ code: SpanStatusCode.OK });
    span.end();
  };

  return {
    context: activeContext,
    recordFirstToken(): void {
      if (firstTokenSeconds !== undefined || ended) return;
      firstTokenSeconds = (performance.now() - startedAt) / 1000;
      span.setAttribute(ATTR.timeToFirstChunk, firstTokenSeconds);
      getInstruments().ttft.record(firstTokenSeconds, baseMetricAttrs);
    },
    end(result: LlmGenerationResult = {}): void {
      if (ended) return;
      ended = true;
      endOk(result);
    },
    fail(error: unknown): void {
      if (ended) return;
      ended = true;
      const durationSeconds = (performance.now() - startedAt) / 1000;
      span.setAttribute(ATTR.errorType, errorType(error));
      span.setStatus({ code: SpanStatusCode.ERROR });
      getInstruments().operationDuration.record(durationSeconds, {
        ...baseMetricAttrs,
        status: 'error',
      });
      span.end();
    },
  };
}

/** Starts the outer span for an agent turn. Contains no prompt/instructions. */
export function startAgentSpan(ctx: AgentSpanContext): AgentSpanHandle {
  const name = `invoke_agent ${ctx.agentId ?? 'assistant'}`;
  const attributes: Attributes = {
    [ATTR.operation]: 'invoke_agent',
    ...(ctx.agentId === undefined
      ? {}
      : { [ATTR.agentId]: ctx.agentId, [ATTR.agentName]: ctx.agentId }),
    ...(ctx.model === undefined ? {} : { [ATTR.requestModel]: ctx.model }),
    ...(ctx.provider === undefined ? {} : { [ATTR.provider]: ctx.provider }),
    ...sessionAttributes(ctx.conversationId),
  };
  const span = trace
    .getTracer('mera-agent')
    .startSpan(name, { kind: SpanKind.INTERNAL, attributes }, context.active());
  const activeContext = trace.setSpan(context.active(), span);
  const startedAt = performance.now();
  const metricAttrs = metricAttributes({
    provider: ctx.provider,
    model: ctx.model,
    operation: 'invoke_agent',
  });
  let ended = false;

  const finish = (status: 'ok' | 'error', error?: unknown): void => {
    if (ended) return;
    ended = true;
    const durationSeconds = (performance.now() - startedAt) / 1000;
    if (status === 'error') {
      span.setAttribute(ATTR.errorType, errorType(error));
      span.setStatus({ code: SpanStatusCode.ERROR });
    } else {
      span.setStatus({ code: SpanStatusCode.OK });
    }
    getInstruments().agentDuration.record(durationSeconds, {
      ...metricAttrs,
      status,
    });
    span.end();
  };

  return {
    context: activeContext,
    setSteps(steps: number): void {
      if (ended || !Number.isFinite(steps)) return;
      span.setAttribute(ATTR.agentSteps, steps);
    },
    end(result = {}): void {
      if (ended) return;
      if (result.steps !== undefined && Number.isFinite(result.steps)) {
        span.setAttribute(ATTR.agentSteps, result.steps);
      }
      if (result.toolCalls !== undefined && Number.isFinite(result.toolCalls)) {
        span.setAttribute(ATTR.agentToolCalls, result.toolCalls);
      }
      finish('ok');
    },
    fail(error: unknown): void {
      finish('error', error);
    },
  };
}

/**
 * Wraps one tool execution in an `execute_tool` span. Only the tool name,
 * success flag and duration are recorded; arguments/output are not.
 */
export async function withToolSpan<T>(
  name: string,
  ctx: ToolSpanContext | undefined,
  fn: () => Promise<T>,
): Promise<T> {
  const parent = ctx?.parentContext ?? context.active();
  const attributes: Attributes = {
    [ATTR.operation]: 'execute_tool',
    [ATTR.toolName]: name,
    [ATTR.toolType]: 'function',
    ...(ctx?.agentId === undefined ? {} : { [ATTR.agentId]: ctx.agentId }),
    ...sessionAttributes(ctx?.conversationId),
  };
  const span = trace
    .getTracer('mera-agent')
    .startSpan(`execute_tool ${name}`, { kind: SpanKind.INTERNAL, attributes }, parent);
  const spanContext = trace.setSpan(parent, span);
  const startedAt = performance.now();
  let status: 'ok' | 'error' = 'ok';

  try {
    const result = await context.with(spanContext, fn);
    span.setAttribute(ATTR.toolSuccess, true);
    span.setStatus({ code: SpanStatusCode.OK });
    return result;
  } catch (error) {
    status = 'error';
    span.setAttribute(ATTR.toolSuccess, false);
    span.setAttribute(ATTR.errorType, errorType(error));
    span.setStatus({ code: SpanStatusCode.ERROR });
    throw error;
  } finally {
    getInstruments().toolDuration.record((performance.now() - startedAt) / 1000, {
      tool: name,
      status,
    });
    span.end();
  }
}
