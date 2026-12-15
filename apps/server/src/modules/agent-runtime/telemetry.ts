import { BaseCallbackHandler } from '@langchain/core/callbacks/base';
import type { BaseMessage } from '@langchain/core/messages';
import type { LLMResult } from '@langchain/core/outputs';
import type { Serialized } from '@langchain/core/load/serializable';
import { getModelCard, ProviderId } from '@mera/model-catalog';
import {
  startLlmSpan,
  type Context,
  type LlmSpanHandle,
  type LlmUsage,
} from '@mera/observability';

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

const asRecord = (value: unknown): Record<string, unknown> | undefined =>
  value !== null && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : undefined;

const asNumber = (value: unknown): number | undefined =>
  typeof value === 'number' && Number.isFinite(value) && value >= 0 ? value : undefined;

const asString = (value: unknown): string | undefined =>
  typeof value === 'string' && value !== '' ? value : undefined;

function compactUsage(values: LlmUsage): LlmUsage | undefined {
  const entries = Object.entries(values).filter(([, value]) => value !== undefined);
  return entries.length === 0 ? undefined : (Object.fromEntries(entries) as LlmUsage);
}

function usageFromMetadata(metadata: Record<string, unknown>): LlmUsage | undefined {
  const inputDetails = asRecord(metadata.input_token_details);
  const outputDetails = asRecord(metadata.output_token_details);
  return compactUsage({
    cachedInputTokens: asNumber(inputDetails?.cache_read),
    inputTokens: asNumber(metadata.input_tokens),
    outputTokens: asNumber(metadata.output_tokens),
    reasoningTokens: asNumber(outputDetails?.reasoning),
    totalTokens: asNumber(metadata.total_tokens),
  });
}

function usageFromTokenUsage(value: unknown): LlmUsage | undefined {
  const usage = asRecord(value);
  if (usage === undefined) return undefined;

  const promptDetails = asRecord(usage.prompt_tokens_details);
  const inputDetails = asRecord(usage.input_tokens_details);
  const completionDetails = asRecord(usage.completion_tokens_details);
  const outputDetails = asRecord(usage.output_token_details);

  return compactUsage({
    cachedInputTokens:
      asNumber(promptDetails?.cached_tokens) ??
      asNumber(inputDetails?.cache_read) ??
      asNumber(asRecord(usage.input_token_details)?.cache_read),
    inputTokens:
      asNumber(usage.promptTokens) ??
      asNumber(usage.prompt_tokens) ??
      asNumber(usage.input_tokens),
    outputTokens:
      asNumber(usage.completionTokens) ??
      asNumber(usage.completion_tokens) ??
      asNumber(usage.output_tokens),
    reasoningTokens:
      asNumber(completionDetails?.reasoning_tokens) ?? asNumber(outputDetails?.reasoning),
    totalTokens: asNumber(usage.totalTokens) ?? asNumber(usage.total_tokens),
  });
}

/**
 * Extracts token usage from a LangChain LLMResult across the shapes used by
 * ChatOpenAI streaming and non-streaming responses.
 */
export function extractLlmUsage(output: LLMResult): LlmUsage | undefined {
  const generation = asRecord(output.generations[0]?.[0]);
  const message = asRecord(generation?.message);

  const metadata = asRecord(message?.usage_metadata);
  if (metadata !== undefined) {
    const usage = usageFromMetadata(metadata);
    if (usage !== undefined) return usage;
  }

  const llmOutput = asRecord(output.llmOutput);
  const candidates: unknown[] = [
    llmOutput?.tokenUsage,
    llmOutput?.usage,
    llmOutput?.token_usage,
    asRecord(generation?.generationInfo)?.tokenUsage,
    asRecord(message?.response_metadata)?.tokenUsage,
  ];

  for (const candidate of candidates) {
    const usage = usageFromTokenUsage(candidate);
    if (usage !== undefined) return usage;
  }

  return undefined;
}

function extractFinishReason(output: LLMResult): string | null | undefined {
  const generation = asRecord(output.generations[0]?.[0]);
  const message = asRecord(generation?.message);
  const generationInfo = asRecord(generation?.generationInfo);
  const responseMetadata = asRecord(message?.response_metadata);
  const llmOutput = asRecord(output.llmOutput);

  return (
    asString(generationInfo?.finish_reason) ??
    asString(generationInfo?.finishReason) ??
    asString(responseMetadata?.finish_reason) ??
    asString(llmOutput?.finish_reason)
  );
}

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

export interface AgentTelemetryContext {
  agentId?: string;
  conversationId?: string;
  model?: string;
  provider?: string;
}

interface HandlerContext extends AgentTelemetryContext {
  parentContext: Context;
  stream: boolean;
}

/**
 * LangChain callback adapter: opens one metadata-only LLM span per model call,
 * records TTFT/token/TPS/cost metrics and never stores prompts or completions.
 */
export class LangChainTelemetryHandler extends BaseCallbackHandler {
  override readonly name = 'mera-telemetry';
  private readonly spans = new Map<string, LlmSpanHandle>();

  constructor(private readonly telemetry: HandlerContext) {
    super();
  }

  private start(runId: string): void {
    if (this.spans.has(runId)) return;
    const model = this.telemetry.model ?? 'unknown';
    const handle = startLlmSpan(
      {
        agentId: this.telemetry.agentId,
        conversationId: this.telemetry.conversationId,
        model,
        provider: this.telemetry.provider,
        stream: this.telemetry.stream,
      },
      this.telemetry.parentContext,
    );
    this.spans.set(runId, handle);
  }

  override handleChatModelStart(
    _llm: Serialized,
    _messages: BaseMessage[][],
    runId: string,
  ): void {
    this.start(runId);
  }

  override handleLLMStart(_llm: Serialized, _prompts: string[], runId: string): void {
    this.start(runId);
  }

  override handleLLMNewToken(
    _token: string,
    _idx: { completion: number; prompt: number },
    runId: string,
  ): void {
    this.spans.get(runId)?.recordFirstToken();
  }

  override handleLLMEnd(output: LLMResult, runId: string): void {
    const handle = this.spans.get(runId);
    if (handle === undefined) return;
    this.spans.delete(runId);
    const usage = extractLlmUsage(output);
    const provider = this.telemetry.provider;
    const model = this.telemetry.model;
    handle.end({
      costUsd:
        usage !== undefined && provider !== undefined && model !== undefined
          ? estimateCostUsd(provider, model, usage)
          : undefined,
      finishReason: extractFinishReason(output),
      usage,
    });
  }

  override handleLLMError(error: Error, runId: string): void {
    const handle = this.spans.get(runId);
    if (handle === undefined) return;
    this.spans.delete(runId);
    handle.fail(error);
  }
}

export function createLangChainTelemetryHandler(
  context: AgentTelemetryContext & { parentContext: Context; stream: boolean },
): LangChainTelemetryHandler {
  return new LangChainTelemetryHandler(context);
}
