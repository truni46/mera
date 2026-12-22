import { env } from '@mera/config';
import { getModelCard, getProviderCard, ProviderId } from '@mera/model-catalog';
import type { ModelCard } from '@mera/model-catalog';
import { ModelRuntime, reasoningCapability } from '@mera/model-runtime';
import type { ModelInfo } from '@mera/model-runtime';
import type {
  AvailableModel,
  ModelKind,
  ModelModalities,
  ModelPriceSummary,
  ProviderModels,
} from '@mera/types';
import {
  isLocalProvider,
  isSupportedProvider,
  providerEndpoint,
  SUPPORTED_PROVIDERS,
  type Provider,
} from './model';
import type { ModelsDevCatalog } from './modelsDev';

export const PROVIDER_LABELS: Record<Provider, string> = {
  anthropic: 'Anthropic',
  deepseek: 'DeepSeek',
  gemini: 'Google (legacy)',
  google: 'Google',
  ollama: 'Ollama',
  openai: 'OpenAI',
  openrouter: 'OpenRouter',
  vllm: 'vLLM',
};

/** Runtime ids are normalized: the legacy `gemini` speaks Google's endpoint. */
export const CATALOG_PROVIDER: Record<Provider, ProviderId> = {
  anthropic: ProviderId.Anthropic,
  deepseek: ProviderId.DeepSeek,
  gemini: ProviderId.Google,
  google: ProviderId.Google,
  ollama: ProviderId.Ollama,
  openai: ProviderId.OpenAI,
  openrouter: ProviderId.OpenRouter,
  vllm: ProviderId.VLLM,
};

/** Tokens that read better upper-cased when no catalog card names the model. */
const ACRONYMS = new Set(['ai', 'api', 'glm', 'gpt', 'llm', 'tts', 'vl']);

/**
 * Best-effort display name for a provider id with no catalog card:
 * `gemini-2.5-flash` → "Gemini 2.5 Flash", `gpt-4o-mini` → "GPT 4o Mini".
 * A namespaced id (`meta-llama/…`) drops the namespace, like Lobehub's cards.
 */
export function prettyModelName(id: string): string {
  const tail = id.slice(id.lastIndexOf('/') + 1);
  return tail
    .split(/[-_\s]+/)
    .filter((token) => token !== '')
    .map((token) => {
      if (/^\d/.test(token)) return token;
      if (ACRONYMS.has(token.toLowerCase())) return token.toUpperCase();
      return token === token.toLowerCase() ? token.charAt(0).toUpperCase() + token.slice(1) : token;
    })
    .join(' ');
}

/**
 * A provider's `/models` answer is a flat id list without types, so the kind is
 * inferred from the id. Chat stays the default: everything matched here is a
 * model the chat composer never offers.
 */
const TYPE_KEYWORDS: { keywords: string[]; kind: ModelKind }[] = [
  { keywords: ['rerank'], kind: 'rerank' },
  { keywords: ['embed'], kind: 'embedding' },
  {
    keywords: ['dall-e', 'flux', 'image', 'imagen', 'midjourney', 'stable-diffusion'],
    kind: 'image',
  },
  { keywords: ['audio', 'speech', 'transcribe', 'tts', 'whisper'], kind: 'audio' },
  { keywords: ['moderation'], kind: 'other' },
];

export const inferModelKind = (id: string): ModelKind => {
  const lower = id.toLowerCase();
  const match = TYPE_KEYWORDS.find(({ keywords }) =>
    keywords.some((keyword) => lower.includes(keyword)),
  );
  return match?.kind ?? 'chat';
};

/**
 * Offline seed per provider, used until (or unless) the live catalog answers.
 * Ollama and vLLM serve whatever is pulled or deployed, so only the
 * environment default can be named for them.
 */
const KNOWN_MODELS: Record<Provider, string[]> = {
  anthropic: ['claude-sonnet-4-5', 'claude-haiku-4-5'],
  deepseek: [
    'deepseek-flash',
    'deepseek-v4-flash',
    'deepseek-v4-pro',
    'deepseek-v4-flash-vision-exp',
  ],
  gemini: ['gemini-2.5-flash', 'gemini-2.5-pro'],
  google: ['gemini-2.5-flash', 'gemini-2.5-pro'],
  ollama: [],
  openai: ['gpt-4o-mini', 'gpt-4o'],
  openrouter: [],
  vllm: [],
};

/**
 * Fetches the provider's own model list through `@mera/model-runtime`. The
 * runtime stays stateless; the caller decides how long to cache the answer.
 */
export async function fetchProviderModels(
  provider: Provider,
  credential: { apiKey: string; baseUrl?: string },
): Promise<ModelInfo[]> {
  const baseUrl =
    credential.baseUrl ??
    providerEndpoint(provider) ??
    getProviderCard(CATALOG_PROVIDER[provider])?.defaultBaseUrl;
  if (baseUrl === undefined) throw new Error(`No endpoint configured for ${provider}`);

  const runtime = ModelRuntime.create({
    apiKey: credential.apiKey,
    baseUrl,
    provider: CATALOG_PROVIDER[provider],
  });

  return runtime.listModels();
}

/** Live metadata when the provider answered, else the offline seed. */
const modelsFor = (
  provider: Provider,
  liveModels?: readonly ModelInfo[],
): { id: string; info?: ModelInfo }[] => {
  const byId = new Map((liveModels ?? []).map((model) => [model.id, model]));
  const source =
    liveModels !== undefined && liveModels.length > 0
      ? liveModels.map((model) => model.id).sort((a, b) => a.localeCompare(b))
      : KNOWN_MODELS[provider];
  // The deployment's own model is listed first so the default is easy to find.
  const list = env.llm.provider === provider ? [env.llm.model, ...source] : source;

  return [...new Set(list)].map((id) => {
    const info = byId.get(id);
    return info === undefined ? { id } : { id, info };
  });
};

const priceSummary = (
  card?: ModelCard,
  info?: ModelInfo,
  fallback?: ModelInfo,
): ModelPriceSummary | undefined => {
  const fromInfo = (value?: ModelInfo): ModelPriceSummary | undefined => {
    if (value?.pricing === undefined) return undefined;
    const { cachedInput, currency, input, output } = value.pricing;
    if (input === undefined && output === undefined && cachedInput === undefined) return undefined;

    return {
      currency,
      ...(input === undefined ? {} : { input }),
      ...(output === undefined ? {} : { output }),
      ...(cachedInput === undefined ? {} : { cachedInput }),
    };
  };

  const live = fromInfo(info);
  if (live !== undefined) return live;

  if (card?.pricing !== undefined) {
    const rate = (name: string) =>
      card.pricing?.units.find((unit) => unit.name === name)?.rate;
    const input = rate('textInput');
    const output = rate('textOutput');
    const cachedInput = rate('textInput_cacheRead');
    if (input !== undefined || output !== undefined || cachedInput !== undefined) {
      return {
        currency: card.pricing.currency,
        ...(input === undefined ? {} : { input }),
        ...(output === undefined ? {} : { output }),
        ...(cachedInput === undefined ? {} : { cachedInput }),
      };
    }
  }

  return fromInfo(fallback);
};

const modalities = (
  card?: ModelCard,
  info?: ModelInfo,
  fallback?: ModelInfo,
): ModelModalities | undefined => {
  const input = info?.inputModalities ?? card?.inputModalities ?? fallback?.inputModalities;
  const output = info?.outputModalities ?? card?.outputModalities ?? fallback?.outputModalities;
  if (input === undefined && output === undefined) return undefined;

  return { input: input ?? ['text'], output: output ?? ['text'] };
};

const aliasIds = (id: string): string[] => {
  const withoutPrefix = id.replace(/^models\//, '');
  const withoutVariant = withoutPrefix.replace(/:(free|beta|extended|thinking)$/i, '');
  const withoutDate = withoutVariant.replace(/(?:-\d{8}|-\d{4}-\d{2}-\d{2})$/, '');
  return [...new Set([id, withoutPrefix, withoutVariant, withoutDate])];
};

export const findCard = (providerId: ProviderId, id: string): ModelCard | undefined => {
  for (const candidate of aliasIds(id)) {
    const card = getModelCard(providerId, candidate);
    if (card !== undefined) return card;
  }
  return undefined;
};

export const findFallbackModel = (
  models: ReadonlyMap<string, ModelInfo> | undefined,
  id: string,
): ModelInfo | undefined => {
  if (models === undefined) return undefined;
  for (const candidate of aliasIds(id)) {
    const model = models.get(candidate);
    if (model !== undefined) return model;
  }
  return undefined;
};

/** Provider-neutral tail so one retired id hides the same model across providers. */
const modelTail = (id: string): string =>
  id.replace(/^models\//, '').replace(/^[^/]+\//, '');

const deprecatedModelIds = (catalog: ModelsDevCatalog): ReadonlySet<string> => {
  const ids = new Set<string>();
  for (const shard of Object.values(catalog)) {
    if (shard === undefined) continue;
    for (const [id, info] of shard) {
      if (info.deprecated === true) ids.add(modelTail(id));
    }
  }
  return ids;
};

/**
 * Whether metadata says the model supports reasoning: live provider metadata
 * (OpenRouter capabilities or `supportsReasoning`), the static card, then
 * models.dev. A live OpenRouter entry without reasoning is authoritative.
 */
export function reasoningSupportFor(
  provider: Provider,
  id: string,
  info?: ModelInfo,
  fallback?: ModelInfo,
): boolean {
  const providerId = CATALOG_PROVIDER[provider];
  const card = findCard(providerId, id);
  const liveSupport = info?.reasoning !== undefined ? true : info?.supportsReasoning;
  if (providerId === ProviderId.OpenRouter && info !== undefined) return liveSupport === true;
  const fallbackSupport =
    fallback?.reasoning !== undefined ? true : fallback?.supportsReasoning;
  return (
    liveSupport ??
    (card?.abilities !== undefined ? card.abilities.includes('reasoning') : undefined) ??
    fallbackSupport ??
    false
  );
}

const toAvailable = (
  provider: Provider,
  id: string,
  info?: ModelInfo,
  fallback?: ModelInfo,
): AvailableModel => {
  const providerId = CATALOG_PROVIDER[provider];
  const card = findCard(providerId, id);
  const modalityPair = modalities(card, info, fallback);
  const price = priceSummary(card, info, fallback);
  const contextWindowTokens =
    info?.contextWindowTokens ?? card?.contextWindowTokens ?? fallback?.contextWindowTokens;
  const maxOutput = info?.maxOutput ?? card?.maxOutput ?? fallback?.maxOutput;
  const releasedAt = info?.releasedAt ?? card?.releasedAt ?? fallback?.releasedAt;
  // Reasoning is exposed only when metadata says the model supports it: live
  // provider metadata (OpenRouter capabilities or supportsReasoning), the static
  // card, or the models.dev shard. Known OpenRouter models trust the live entry.
  const supportsReasoning = reasoningSupportFor(provider, id, info, fallback);
  const reasoning = supportsReasoning
    ? (info?.reasoning ?? fallback?.reasoning ?? reasoningCapability(providerId, id))
    : undefined;

  return {
    id,
    // A catalog card carries the marketing name; models.dev names unknown ids.
    name: card?.displayName ?? fallback?.displayName ?? prettyModelName(id),
    type: info?.kind ?? fallback?.kind ?? inferModelKind(id),
    ...(reasoning === undefined ? {} : { reasoning }),
    ...(modalityPair === undefined ? {} : { modalities: modalityPair }),
    ...(price === undefined ? {} : { pricing: price }),
    ...(contextWindowTokens === undefined ? {} : { contextWindowTokens }),
    ...(maxOutput === undefined ? {} : { maxOutput }),
    ...(releasedAt === undefined ? {} : { releasedAt }),
  };
};

/**
 * @param userProviders Providers the user saved a BYOK key for; nothing else is
 * offered, so the deployment never spends its own credentials.
 * @param liveModels Model metadata fetched from each provider, keyed by provider id.
 * @param modelsDev Static metadata from models.dev, used to fill gaps the
 * provider's `/models` answer does not publish (OpenAI, Anthropic, Google...).
 */
export function listModelCatalog(
  userProviders: readonly string[] = [],
  liveModels: Partial<Record<Provider, readonly ModelInfo[]>> = {},
  modelsDev: ModelsDevCatalog = {},
): ProviderModels[] {
  const catalog: ProviderModels[] = [];
  // `gemini` is the pre-rename id of `google`: offer it only when that is the
  // provider the user actually saved, so the same models never appear twice.
  const hasGoogle = userProviders.includes('google');
  const deprecated = deprecatedModelIds(modelsDev);

  for (const provider of SUPPORTED_PROVIDERS) {
    if (provider === 'gemini' && hasGoogle) continue;
    if (!userProviders.includes(provider) && !isLocalProvider(provider)) continue;

    const entries = modelsFor(provider, liveModels[provider]);
    if (entries.length === 0) continue;

    const providerId = CATALOG_PROVIDER[provider];
    const fallbackModels = modelsDev[providerId];
    const models = entries.flatMap((entry) => {
      const fallback = findFallbackModel(fallbackModels, entry.id);
      if (
        entry.info?.deprecated === true ||
        fallback?.deprecated === true ||
        deprecated.has(modelTail(entry.id))
      ) {
        return [];
      }
      return [toAvailable(provider, entry.id, entry.info, fallback)];
    });
    if (models.length === 0) continue;

    catalog.push({
      label: PROVIDER_LABELS[provider],
      models,
      provider,
    });
  }

  return catalog;
}

/** The composer's default: the deployment's own chat model, else the first one. */
export function defaultChatModel(
  catalog: readonly ProviderModels[],
): { model: string; provider: string } | null {
  const preferred = catalog.find((entry) => entry.provider === env.llm.provider);
  const preferredModel = preferred?.models.find(
    (model) => model.id === env.llm.model && model.type === 'chat',
  );
  if (preferred !== undefined && preferredModel !== undefined) {
    return { model: preferredModel.id, provider: preferred.provider };
  }

  for (const entry of catalog) {
    const first = entry.models.find((model) => model.type === 'chat');
    if (first !== undefined) return { model: first.id, provider: entry.provider };
  }

  return null;
}

/** A chat turn is only accepted for a chat model the catalog lists. */
export const isSelectableChatModel = (
  catalog: readonly ProviderModels[],
  provider: string,
  model: string,
): boolean =>
  isSupportedProvider(provider) &&
  catalog.some(
    (entry) =>
      entry.provider === provider &&
      entry.models.some((candidate) => candidate.id === model && candidate.type === 'chat'),
  );
