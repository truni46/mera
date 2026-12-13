import { env } from '@mera/config';
import { getModelCard, getProviderCard, ProviderId } from '@mera/model-catalog';
import { ModelRuntime } from '@mera/model-runtime';
import type {
  AvailableModel,
  ModelKind,
  ProviderModels,
  ReasoningEffort,
} from '@mera/types';
import {
  isLocalProvider,
  isSupportedProvider,
  providerEndpoint,
  SUPPORTED_PROVIDERS,
  type Provider,
} from './model';

export const PROVIDER_LABELS: Record<Provider, string> = {
  anthropic: 'Anthropic',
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
  gemini: ProviderId.Google,
  google: ProviderId.Google,
  ollama: ProviderId.Ollama,
  openai: ProviderId.OpenAI,
  openrouter: ProviderId.OpenRouter,
  vllm: ProviderId.VLLM,
};

const REASONING_EFFORTS: ReasoningEffort[] = ['low', 'medium', 'high'];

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
 * Only OpenAI reasoning models (o-series, gpt-5) accept `reasoning_effort`.
 * The composer hides the effort menu for everything else.
 */
export const supportsReasoningEffort = (provider: string, model: string): boolean =>
  provider === 'openai' && /^(o\d|gpt-5)/i.test(model);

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
export async function fetchProviderModelIds(
  provider: Provider,
  credential: { apiKey: string; baseUrl?: string },
): Promise<string[]> {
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

  const models = await runtime.listModels();
  return models.map((model) => model.id);
}

/** Live ids when the provider answered, else the offline seed. */
const modelsFor = (provider: Provider, liveIds?: readonly string[]): string[] => {
  const source =
    liveIds !== undefined && liveIds.length > 0
      ? [...liveIds].sort((a, b) => a.localeCompare(b))
      : KNOWN_MODELS[provider];
  // The deployment's own model is listed first so the default is easy to find.
  const list = env.llm.provider === provider ? [env.llm.model, ...source] : source;
  return [...new Set(list)];
};

const toAvailable = (provider: Provider, id: string): AvailableModel => ({
  id,
  // A catalog card carries the marketing name; unknown ids are prettified.
  name: getModelCard(CATALOG_PROVIDER[provider], id)?.displayName ?? prettyModelName(id),
  type: inferModelKind(id),
  ...(supportsReasoningEffort(provider, id)
    ? { reasoningEfforts: [...REASONING_EFFORTS] }
    : {}),
});

/**
 * @param userProviders Providers the user saved a BYOK key for; nothing else is
 * offered, so the deployment never spends its own credentials.
 * @param liveModels Model ids fetched from each provider, keyed by provider id.
 */
export function listModelCatalog(
  userProviders: readonly string[] = [],
  liveModels: Partial<Record<Provider, readonly string[]>> = {},
): ProviderModels[] {
  const catalog: ProviderModels[] = [];
  // `gemini` is the pre-rename id of `google`: offer it only when that is the
  // provider the user actually saved, so the same models never appear twice.
  const hasGoogle = userProviders.includes('google');

  for (const provider of SUPPORTED_PROVIDERS) {
    if (provider === 'gemini' && hasGoogle) continue;
    if (!userProviders.includes(provider) && !isLocalProvider(provider)) continue;

    const ids = modelsFor(provider, liveModels[provider]);
    if (ids.length === 0) continue;

    catalog.push({
      label: PROVIDER_LABELS[provider],
      models: ids.map((id) => toAvailable(provider, id)),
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
