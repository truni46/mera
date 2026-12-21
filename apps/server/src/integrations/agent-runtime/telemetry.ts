import type { LLMTrace, LLMTraceInput, LLMTraceOutput } from '@mera/agent-runtime';
import { getModelCard, ProviderId } from '@mera/model-catalog';
import { context as otelContext, startLlmSpan } from '@mera/observability';
import type { Context, LlmUsage } from '@mera/observability';

const PROVIDER_IDS: Record<string, ProviderId> = {
  anthropic: ProviderId.Anthropic,
  deepseek: ProviderId.DeepSeek,
  gemini: ProviderId.Google,
  google: ProviderId.Google,
  ollama: ProviderId.Ollama,
  openai: ProviderId.OpenAI,
  openrouter: ProviderId.OpenRouter,
  vllm: ProviderId.VLLM,
};

function unitRate(card: ReturnType<typeof getModelCard>, name: string): number | undefined {
  const unit = card?.pricing?.units.find((item) => item.name === name);
  return unit?.unit === 'millionTokens' ? unit.rate : undefined;
}

/** Best-effort USD cost from static catalog prices; undefined when unavailable. */
export function estimateCostUsd(
  provider: string,
  model: string,
  usage: LlmUsage,
): number | undefined {
  const providerId = PROVIDER_IDS[provider];
  if (providerId === undefined) return undefined;
  const card = getModelCard(providerId, model);
  if (card?.pricing === undefined || card.pricing.currency !== 'USD') return undefined;

  const inputRate = unitRate(card, 'textInput');
  const outputRate = unitRate(card, 'textOutput');
  const cacheRate = unitRate(card, 'textInput_cacheRead') ?? inputRate;
  let cost = 0;
  let known = false;

  if (usage.inputTokens !== undefined) {
    if (inputRate === undefined || cacheRate === undefined) return undefined;
    const cached = Math.min(usage.cachedInputTokens ?? 0, usage.inputTokens);
    cost += ((usage.inputTokens - cached) * inputRate + cached * cacheRate) / 1_000_000;
    known = true;
  }

  if (usage.outputTokens !== undefined) {
    if (outputRate === undefined) return undefined;
    cost += (usage.outputTokens * outputRate) / 1_000_000;
    known = true;
  }

  return known ? cost : undefined;
}

export interface LlmTraceOptions {
  agentId?: string;
  conversationId?: string;
  model: string;
  provider?: string;
  parentContext?: Context;
}

/**
 * Opens one metadata-only LLM span per model call and records TTFT, tokens and
 * cost. Prompts and completions never reach the span.
 */
export function createLlmTrace(input: LLMTraceInput, options: LlmTraceOptions): LLMTrace {
  const model = input.model ?? options.model;
  const provider = input.provider ?? options.provider;
  const conversationId = input.conversationId ?? options.conversationId;
  const handle = startLlmSpan(
    {
      ...(options.agentId === undefined ? {} : { agentId: options.agentId }),
      ...(conversationId === undefined ? {} : { conversationId }),
      model,
      ...(provider === undefined ? {} : { provider }),
      operation: 'chat',
      stream: true,
    },
    options.parentContext,
  );
  let output: LLMTraceOutput | undefined;
  let closed = false;

  return {
    async run<T>(task: () => Promise<T>): Promise<T> {
      return otelContext.with(handle.context, task);
    },
    onFirstChunk(): void {
      handle.recordFirstToken();
    },
    recordResult(result: LLMTraceOutput): void {
      output = result;
    },
    close(error?: unknown): void {
      if (closed) return;
      closed = true;
      if (error !== undefined) {
        handle.fail(error);
        return;
      }
      const usage = output?.usage;
      const costUsd =
        usage === undefined || provider === undefined
          ? undefined
          : estimateCostUsd(provider, model, usage);
      handle.end({
        ...(usage === undefined ? {} : { usage }),
        ...(output?.finishReason === undefined ? {} : { finishReason: output.finishReason }),
        ...(costUsd === undefined ? {} : { costUsd }),
      });
    },
  };
}
