import { logger } from '@mera/config';
import { ProviderId } from '@mera/model-catalog';
import type { ModelInfo, ModelInfoPricing } from '@mera/model-runtime';
import { REASONING_EFFORTS } from '@mera/types';
import type { ModelKind, ModelModality, ModelReasoning, ReasoningEffort } from '@mera/types';

/**
 * models.dev v2 publishes one shard per provider. The path is experimental but
 * far cheaper than the 7 MB v1 `api.json`: ~100 KB per shard, OpenRouter ~850 KB.
 */
const SHARD_BASE_URL = 'https://models.dev/experimental/v2.0/providers';
const CACHE_TTL_MS = 24 * 60 * 60 * 1000;
const RETRY_TTL_MS = 5 * 60 * 1000;
const FETCH_TIMEOUT_MS = 8_000;

/** Models.dev metadata keyed by catalog provider, then by the provider's model id. */
export type ModelsDevCatalog = Partial<Record<ProviderId, ReadonlyMap<string, ModelInfo>>>;

const PROVIDERS: readonly ProviderId[] = [
  ProviderId.Anthropic,
  ProviderId.DeepSeek,
  ProviderId.Google,
  ProviderId.OpenAI,
  ProviderId.OpenRouter,
];

const asRecord = (value: unknown): Record<string, unknown> | undefined =>
  typeof value === 'object' && value !== null ? (value as Record<string, unknown>) : undefined;

const asString = (value: unknown): string | undefined =>
  typeof value === 'string' && value !== '' ? value : undefined;

const asPositiveNumber = (value: unknown): number | undefined =>
  typeof value === 'number' && Number.isFinite(value) && value > 0 ? value : undefined;

const asNonNegativeNumber = (value: unknown): number | undefined =>
  typeof value === 'number' && Number.isFinite(value) && value >= 0 ? value : undefined;

/** Cache-write prices are an object keyed by TTL (`5m`, `1h`); use the cheapest. */
const firstCacheWritePrice = (value: unknown): number | undefined => {
  const direct = asNonNegativeNumber(value);
  if (direct !== undefined) return direct;

  const byTtl = asRecord(value);
  if (byTtl === undefined) return undefined;

  const prices = Object.values(byTtl)
    .map(asNonNegativeNumber)
    .filter((price): price is number => price !== undefined);
  return prices.length === 0 ? undefined : Math.min(...prices);
};

/** v2 publishes MIME types (`image/png`, `application/pdf`), v1 bare kinds. */
const toModality = (value: string): ModelModality | undefined => {
  if (value.startsWith('image/')) return 'image';
  if (value.startsWith('audio/')) return 'audio';
  if (value.startsWith('video/')) return 'video';
  if (value === 'application/pdf' || value === 'pdf') return 'file';
  if (value === 'file') return 'file';

  return value === 'text' || value === 'image' || value === 'audio' || value === 'video'
    ? value
    : undefined;
};

/** models.dev publishes richer kinds than the composer needs; non-chat kinds stay callable. */
const toModelKind = (value: unknown): ModelKind | undefined => {
  switch (asString(value)) {
    case 'chat':
      return 'chat';
    case 'embedding':
      return 'embedding';
    case 'image':
      return 'image';
    case 'audio':
    case 'speech':
    case 'transcription':
      return 'audio';
    case 'reranking':
      return 'rerank';
    case 'video':
    case 'realtime':
    case 'decision':
      return 'other';
    default:
      return undefined;
  }
};

const isEffort = (value: unknown): value is ReasoningEffort =>
  typeof value === 'string' && (REASONING_EFFORTS as readonly string[]).includes(value);

const toReasoning = (
  value: unknown,
): { reasoning?: ModelReasoning; supportsReasoning?: boolean } => {
  const reasoning = asRecord(value);
  if (reasoning === undefined) return {};

  const supported = typeof reasoning.supported === 'boolean' ? reasoning.supported : undefined;
  if (supported !== true) {
    return supported === undefined ? {} : { supportsReasoning: false };
  }

  const effortList = Array.isArray(reasoning.effort)
    ? reasoning.effort.filter(isEffort)
    : [];
  const efforts = effortList.filter((effort) => effort !== 'none');
  const toggle = reasoning.toggle === true || effortList.includes('none');
  const defaultField = asRecord(reasoning.default);
  const defaultValue = defaultField?.value;
  const defaultType = asString(defaultField?.type);

  if (efforts.length > 0) {
    const defaultEffort =
      isEffort(defaultValue) && defaultValue !== 'none'
        ? defaultValue
        : efforts.includes('medium')
          ? 'medium'
          : (efforts[efforts.length - 1] ?? 'medium');
    return {
      reasoning: {
        canDisable: toggle,
        defaultEffort,
        efforts,
        mode: 'effort',
      },
      supportsReasoning: true,
    };
  }

  if (toggle || defaultType === 'toggle') {
    const defaultEffort: ReasoningEffort = defaultValue === true ? 'high' : 'none';
    return {
      reasoning: {
        canDisable: true,
        defaultEffort,
        efforts: ['high'],
        mode: 'toggle',
      },
      supportsReasoning: true,
    };
  }

  return { supportsReasoning: true };
};

const toModalities = (value: unknown): ModelModality[] | undefined => {
  if (!Array.isArray(value)) return undefined;

  const modalities = value.flatMap((entry) => {
    if (typeof entry !== 'string') return [];
    const modality = toModality(entry);
    return modality === undefined ? [] : [modality];
  });
  const unique = [...new Set(modalities)];
  return unique.length > 0 ? unique : undefined;
};

const toPricing = (cost: Record<string, unknown> | undefined): ModelInfoPricing | undefined => {
  const text = asRecord(cost?.text);
  const audio = asRecord(cost?.audio);
  const input = asRecord(text?.input) ?? asRecord(audio?.input);
  const output = asRecord(text?.output) ?? asRecord(audio?.output);
  const cache = asRecord(input?.cache);

  const priceIn = asNonNegativeNumber(input?.price);
  const priceOut = asNonNegativeNumber(output?.price);
  const cachedInput = asNonNegativeNumber(cache?.read);
  const writeCacheInput = firstCacheWritePrice(cache?.write);

  if (
    priceIn === undefined &&
    priceOut === undefined &&
    cachedInput === undefined &&
    writeCacheInput === undefined
  ) {
    return undefined;
  }

  return {
    currency: 'USD',
    ...(priceIn === undefined ? {} : { input: priceIn }),
    ...(priceOut === undefined ? {} : { output: priceOut }),
    ...(cachedInput === undefined ? {} : { cachedInput }),
    ...(writeCacheInput === undefined ? {} : { writeCacheInput }),
  };
};

const toModelInfo = (id: string, value: unknown): ModelInfo | undefined => {
  const model = asRecord(value);
  if (model === undefined) return undefined;

  const limit = asRecord(model.limit);
  const modalities = asRecord(model.modalities);
  const capabilities = asRecord(model.capabilities);
  const inputModalities = toModalities(modalities?.input);
  const outputModalities = toModalities(modalities?.output);
  const contextWindowTokens = asPositiveNumber(limit?.context);
  const maxOutput = asPositiveNumber(limit?.output);
  const pricing = toPricing(asRecord(model.cost));
  const displayName = asString(model.name);
  const description = asString(model.description);
  const releasedAt = asString(model.release_date);
  const kind = toModelKind(model.type);
  const deprecated = model.status === 'deprecated' ? true : undefined;
  const { reasoning, supportsReasoning } = toReasoning(capabilities?.reasoning);

  return {
    id,
    ...(kind === undefined ? {} : { kind }),
    ...(deprecated === undefined ? {} : { deprecated }),
    ...(displayName === undefined ? {} : { displayName }),
    ...(description === undefined ? {} : { description }),
    ...(contextWindowTokens === undefined ? {} : { contextWindowTokens }),
    ...(maxOutput === undefined ? {} : { maxOutput }),
    ...(inputModalities === undefined ? {} : { inputModalities }),
    ...(outputModalities === undefined ? {} : { outputModalities }),
    ...(pricing === undefined ? {} : { pricing }),
    ...(reasoning === undefined ? {} : { reasoning }),
    ...(supportsReasoning === undefined ? {} : { supportsReasoning }),
    ...(releasedAt === undefined ? {} : { releasedAt }),
  };
};

/** Parses one provider shard (`providers/{id}.json`) from models.dev v2. */
export function indexModelsDevProvider(providerId: ProviderId, body: unknown): Map<string, ModelInfo> {
  const models = asRecord(asRecord(body)?.models);
  if (models === undefined) return new Map();

  const indexed = new Map<string, ModelInfo>();
  for (const [id, value] of Object.entries(models)) {
    const model = toModelInfo(id, value);
    if (model !== undefined) indexed.set(id, model);
  }

  return indexed;
}

interface CacheEntry {
  at: number;
  models: ReadonlyMap<string, ModelInfo>;
}

const cache = new Map<ProviderId, CacheEntry>();
const retryAt = new Map<ProviderId, number>();
const pending = new Map<ProviderId, Promise<CacheEntry | undefined>>();

async function fetchProviderShard(
  providerId: ProviderId,
): Promise<CacheEntry | undefined> {
  const response = await fetch(`${SHARD_BASE_URL}/${providerId}.json`, {
    signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
  });
  if (!response.ok) {
    throw new Error(`models.dev responded with ${response.status} for ${providerId}`);
  }

  const models = indexModelsDevProvider(providerId, await response.json());
  return models.size === 0 ? undefined : { at: Date.now(), models };
}

function loadProviderShard(providerId: ProviderId): Promise<CacheEntry | undefined> {
  const now = Date.now();
  const hit = cache.get(providerId);
  if (hit !== undefined && now - hit.at < CACHE_TTL_MS) return Promise.resolve(hit);
  if (now < (retryAt.get(providerId) ?? 0)) return Promise.resolve(hit);

  const inflight = pending.get(providerId);
  if (inflight !== undefined) return inflight;

  const request = fetchProviderShard(providerId)
    .then((entry) => {
      if (entry !== undefined) {
        cache.set(providerId, entry);
        retryAt.delete(providerId);
        return entry;
      }

      retryAt.set(providerId, Date.now() + RETRY_TTL_MS);
      return hit;
    })
    .catch((error: unknown) => {
      retryAt.set(providerId, Date.now() + RETRY_TTL_MS);
      logger.warn({ err: error, providerId }, 'failed to load the models.dev provider shard');
      return hit;
    })
    .finally(() => {
      pending.delete(providerId);
    });

  pending.set(providerId, request);
  return request;
}

/**
 * Loads only the providers the caller needs. Each shard is cached for a day;
 * a failed shard falls back to its last good copy, so a model menu never breaks.
 */
export async function loadModelsDevCatalog(
  providerIds: readonly ProviderId[] = PROVIDERS,
): Promise<ModelsDevCatalog> {
  const unique = [...new Set(providerIds)];
  const entries = await Promise.all(unique.map(loadProviderShard));
  const catalog: ModelsDevCatalog = {};

  entries.forEach((entry, index) => {
    if (entry !== undefined) catalog[unique[index] as ProviderId] = entry.models;
  });

  return catalog;
}

/** Warm every shard at boot so the first model menu usually needs no wait. */
export function prefetchModelsDevCatalog(): void {
  void loadModelsDevCatalog();
}
