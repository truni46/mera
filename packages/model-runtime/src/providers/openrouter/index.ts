import { ProviderId } from '@mera/model-catalog';
import type { ModelModality } from '@mera/model-catalog';
import { REASONING_EFFORTS } from '@mera/types';
import type { ModelReasoning, ReasoningEffort } from '@mera/types';
import { providerDebug } from '../../core/debug';
import { createOpenAICompatibleRuntime } from '../../core/openaiCompatible';
import type {
  OpenAIChatRequestBody,
  OpenAICompatibleFactoryOptions,
} from '../../core/openaiCompatible';
import { isReasoningEffort } from '../../reasoning';
import type { ChatPayload, ModelInfo } from '../../types';

const MODALITIES = new Set<ModelModality>(['text', 'image', 'audio', 'video', 'file']);

const asRecord = (value: unknown): Record<string, unknown> | undefined =>
  typeof value === 'object' && value !== null ? (value as Record<string, unknown>) : undefined;

const asString = (value: unknown): string | undefined =>
  typeof value === 'string' && value !== '' ? value : undefined;

const asNumber = (value: unknown): number | undefined =>
  typeof value === 'number' && Number.isFinite(value) ? value : undefined;

/** OpenRouter quotes dollars per token; cards and the composer quote per million. */
const pricePerMillion = (value: unknown): number | undefined => {
  const raw = asString(value);
  if (raw === undefined || raw === '-1') return undefined;

  const price = Number(raw);
  if (!Number.isFinite(price) || price < 0) return undefined;
  return Number((price * 1e6).toPrecision(5));
};

const toModalities = (value: unknown): ModelModality[] | undefined => {
  if (!Array.isArray(value)) return undefined;

  const modalities = value.filter(
    (entry): entry is ModelModality =>
      typeof entry === 'string' && MODALITIES.has(entry as ModelModality),
  );
  return modalities.length > 0 ? modalities : undefined;
};

const toReleasedAt = (created: number | undefined): string | undefined => {
  if (created === undefined) return undefined;
  const date = new Date(created * 1000);
  return Number.isNaN(date.getTime()) ? undefined : date.toISOString().slice(0, 10);
};

const toReasoning = (value: unknown): ModelReasoning | undefined => {
  const reasoning = asRecord(value);
  if (reasoning === undefined) return undefined;

  const allowed = REASONING_EFFORTS.filter((effort) => effort !== 'none');
  const supported = Array.isArray(reasoning.supported_efforts)
    ? reasoning.supported_efforts.filter(isReasoningEffort).filter((effort) => effort !== 'none')
    : allowed;
  const matched = allowed.filter((effort) => supported.includes(effort));
  const efforts: ReasoningEffort[] = matched.length > 0 ? matched : [...allowed];
  const defaultCandidate = asString(reasoning.default_effort);
  const defaultEffort =
    defaultCandidate !== undefined &&
    isReasoningEffort(defaultCandidate) &&
    defaultCandidate !== 'none'
      ? defaultCandidate
      : efforts.includes('medium')
        ? 'medium'
        : (efforts[efforts.length - 1] ?? 'high');

  return {
    canDisable: reasoning.mandatory !== true,
    defaultEffort,
    efforts,
    mode: 'effort',
  };
};

const toModelInfo = (entry: unknown): ModelInfo | undefined => {
  const model = asRecord(entry);
  const id = asString(model?.id);
  if (model === undefined || id === undefined) return undefined;

  const architecture = asRecord(model.architecture);
  const pricing = asRecord(model.pricing);
  const topProvider = asRecord(model.top_provider);
  const created = asNumber(model.created);
  const supportedParameters = Array.isArray(model.supported_parameters)
    ? model.supported_parameters.filter((entry): entry is string => typeof entry === 'string')
    : undefined;
  const reasoningSupported =
    supportedParameters === undefined ||
    supportedParameters.some(
      (parameter) =>
        parameter === 'reasoning' ||
        parameter === 'include_reasoning' ||
        parameter === 'reasoning_effort',
    );

  const input = pricePerMillion(pricing?.prompt);
  const output = pricePerMillion(pricing?.completion);
  const cachedInput = pricePerMillion(pricing?.input_cache_read);
  const writeCacheInput = pricePerMillion(pricing?.input_cache_write);
  const hasPrice =
    input !== undefined ||
    output !== undefined ||
    cachedInput !== undefined ||
    writeCacheInput !== undefined;

  const contextWindowTokens =
    asNumber(topProvider?.context_length) ?? asNumber(model.context_length);
  const maxOutput = asNumber(topProvider?.max_completion_tokens);
  const displayName = asString(model.name);
  const description = asString(model.description);
  const releasedAt = toReleasedAt(created);
  const inputModalities = toModalities(architecture?.input_modalities);
  const outputModalities = toModalities(architecture?.output_modalities);
  const reasoning = reasoningSupported ? toReasoning(model.reasoning) : undefined;

  return {
    id,
    ...(created !== undefined ? { created } : {}),
    ...(displayName !== undefined ? { displayName } : {}),
    ...(description !== undefined ? { description } : {}),
    ...(contextWindowTokens !== undefined ? { contextWindowTokens } : {}),
    ...(maxOutput !== undefined ? { maxOutput } : {}),
    ...(inputModalities !== undefined ? { inputModalities } : {}),
    ...(outputModalities !== undefined ? { outputModalities } : {}),
    ...(reasoning !== undefined ? { reasoning } : {}),
    ...(hasPrice
      ? {
          pricing: {
            currency: 'USD' as const,
            ...(input !== undefined ? { input } : {}),
            ...(output !== undefined ? { output } : {}),
            ...(cachedInput !== undefined ? { cachedInput } : {}),
            ...(writeCacheInput !== undefined ? { writeCacheInput } : {}),
          },
        }
      : {}),
    ...(releasedAt !== undefined ? { releasedAt } : {}),
  };
};

/** OpenRouter's `/models` is richer than OpenAI's: modalities, context, price, release date. */
const supportsChatCompletions = (entry: unknown): boolean => {
  const endpoints = asRecord(entry)?.endpoints;
  if (!Array.isArray(endpoints)) return true;

  return endpoints.includes('/api/v1/chat/completions');
};

export const parseOpenRouterModels = (body: unknown): ModelInfo[] => {
  const data = asRecord(body)?.data;
  if (!Array.isArray(data)) return [];

  return data.flatMap((entry) => {
    if (!supportsChatCompletions(entry)) return [];
    const model = toModelInfo(entry);
    return model === undefined ? [] : [model];
  });
};

/**
 * OpenRouter takes its reasoning controls under one `reasoning` object, while
 * the internal payload carries `reasoningEffort`/`thinkingBudget`.
 */
export const params = {
  chatCompletion: {
    handlePayload: (payload: ChatPayload, body: OpenAIChatRequestBody) => {
      const { reasoning_effort: _reasoningEffort, ...rest } = body;
      const reasoning =
        payload.thinkingBudget !== undefined
          ? { max_tokens: payload.thinkingBudget }
          : payload.reasoningEffort !== undefined
            ? { effort: payload.reasoningEffort }
            : undefined;

      return { ...rest, ...(reasoning !== undefined ? { reasoning } : {}) };
    },
  },
  constructorOptions: {
    defaultHeaders: {
      'X-OpenRouter-Title': 'Mera',
    },
  },
  debug: providerDebug(ProviderId.OpenRouter),
  models: {
    parse: parseOpenRouterModels,
  },
  provider: ProviderId.OpenRouter,
} satisfies OpenAICompatibleFactoryOptions;

export const openrouterRuntime = createOpenAICompatibleRuntime(params);
