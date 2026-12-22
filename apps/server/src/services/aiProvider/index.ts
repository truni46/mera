import {
  deleteAiProvider,
  findAiProvider,
  listAiProvidersByUser,
  upsertAiProvider,
  type AiProviderItem,
  type Database,
} from '@mera/db';
import type { BaseChatModel } from '@langchain/core/language_models/chat_models';
import { logger } from '@mera/config';
import { getProviderCard, ProviderId } from '@mera/model-catalog';
import { ModelRuntime, type ModelInfo } from '@mera/model-runtime';
import type { ModelCatalogResponse } from '@mera/types';
import { decryptSecret, encryptSecret, maskSecret } from '../../common/crypto';
import {
  createChatModel,
  isLocalProvider,
  isSupportedProvider,
  providerEndpoint,
  SUPPORTED_PROVIDERS,
  type Provider,
} from '../../integrations/ai/model';
import {
  CATALOG_PROVIDER,
  defaultChatModel,
  fetchProviderModels,
  findFallbackModel,
  listModelCatalog,
  reasoningSupportFor,
} from '../../integrations/ai/models';
import {
  loadModelsDevCatalog,
  type ModelsDevCatalog,
} from '../../integrations/ai/modelsDev';

export interface ProviderCredential {
  apiKey: string;
  baseUrl?: string;
}

/** What the client may see: no ciphertext and no plain key. */
export interface ProviderSummary {
  baseUrl: string | null;
  keyHint: string;
  provider: string;
  updatedAt: Date;
}

const toSummary = (row: AiProviderItem): ProviderSummary => ({
  baseUrl: row.baseUrl,
  keyHint: row.keyHint,
  provider: row.provider,
  updatedAt: row.updatedAt,
});

export interface SaveProviderInput {
  apiKey: string;
  baseUrl?: string;
  provider: string;
}

export async function listProviderSummaries(
  db: Database,
  userId: string,
): Promise<ProviderSummary[]> {
  const rows = await listAiProvidersByUser(db, userId);
  return rows.map(toSummary);
}

export async function saveProviderCredential(
  db: Database,
  userId: string,
  input: SaveProviderInput,
): Promise<ProviderSummary> {
  if (!isSupportedProvider(input.provider)) {
    throw new Error(`Unsupported provider: ${input.provider}`);
  }

  const row = await upsertAiProvider(db, {
    userId,
    provider: input.provider,
    apiKeyEncrypted: encryptSecret(input.apiKey),
    keyHint: maskSecret(input.apiKey),
    baseUrl: input.baseUrl ?? null,
  });

  // A new key may unlock a different model list.
  clearModelCache(userId, input.provider);

  return toSummary(row);
}

export async function removeProviderCredential(
  db: Database,
  userId: string,
  provider: string,
): Promise<boolean> {
  const removed = await deleteAiProvider(db, userId, provider);
  clearModelCache(userId, provider);
  return removed;
}

/** Plain credential for one provider, or null when the user has not saved one. */
export async function credentialFor(
  db: Database,
  userId: string,
  provider: string,
): Promise<ProviderCredential | null> {
  const row = await findAiProvider(db, userId, provider);
  if (row === null) return null;

  return {
    apiKey: decryptSecret(row.apiKeyEncrypted),
    ...(row.baseUrl === null ? {} : { baseUrl: row.baseUrl }),
  };
}

/** Providers the user has configured, so the composer can offer them. */
export async function credentialProviders(db: Database, userId: string): Promise<string[]> {
  const rows = await listAiProvidersByUser(db, userId);
  return rows.map((row) => row.provider);
}

const MODEL_CACHE_TTL_MS = 5 * 60 * 1000;

/** Live model metadata per user+provider; the runtime never caches, the service does. */
const modelCache = new Map<string, { at: number; models: ModelInfo[] }>();

const modelCacheKey = (userId: string, provider: string): string => `${userId}:${provider}`;

function clearModelCache(userId: string, provider: string): void {
  modelCache.delete(modelCacheKey(userId, provider));
}

/**
 * Provider ids worth asking for a catalog: the ones the user has a key for plus
 * the local runtimes, which need no key.
 */
const credentialCandidates = async (db: Database, userId: string): Promise<Provider[]> => {
  const saved = await credentialProviders(db, userId);
  const local = SUPPORTED_PROVIDERS.filter(isLocalProvider);
  return [...new Set([...saved, ...local])].filter(isSupportedProvider);
};

/** Live models for one provider, or undefined when the catalog is unavailable. */
async function liveModelsFor(
  db: Database,
  userId: string,
  provider: Provider,
): Promise<ModelInfo[] | undefined> {
  const key = modelCacheKey(userId, provider);
  const hit = modelCache.get(key);
  if (hit !== undefined && Date.now() - hit.at < MODEL_CACHE_TTL_MS) {
    return hit.models.length > 0 ? hit.models : undefined;
  }

  const credential = await credentialFor(db, userId, provider);
  if (credential === null && !isLocalProvider(provider)) return undefined;

  try {
    const models = await fetchProviderModels(provider, credential ?? { apiKey: '' });
    modelCache.set(key, { at: Date.now(), models });
    return models.length > 0 ? models : undefined;
  } catch (error) {
    // A provider that is down or rejecting the key must not break the menu:
    // fall back to the static list, and retry once the entry expires.
    logger.warn({ err: error, provider }, 'failed to fetch the provider model list');
    modelCache.set(key, { at: Date.now(), models: [] });
    return undefined;
  }
}

/**
 * Everything the user can call: each available provider's live catalog merged
 * with the offline seed. Calls are cached briefly so a menu refresh stays cheap.
 */
export async function modelCatalog(
  db: Database,
  userId: string,
): Promise<ModelCatalogResponse> {
  const providers = await credentialCandidates(db, userId);
  const liveModels: Partial<Record<Provider, readonly ModelInfo[]>> = {};
  const catalogProviders = [
    ...new Set(
      providers
        .filter((provider) => !isLocalProvider(provider))
        .map((provider) => CATALOG_PROVIDER[provider]),
    ),
  ];

  const loadFallback = async (): Promise<ModelsDevCatalog> =>
    catalogProviders.length === 0
      ? {}
      : // OpenRouter's shard carries cross-provider retirement status even for
        // providers whose own shard no longer lists a retired model.
        loadModelsDevCatalog([...new Set([...catalogProviders, ProviderId.OpenRouter])]);

  const [modelsDev] = await Promise.all([
    loadFallback(),
    Promise.all(
      providers.map(async (provider) => {
        const models = await liveModelsFor(db, userId, provider);
        if (models !== undefined) liveModels[provider] = models;
      }),
    ),
  ]);

  const catalog = listModelCatalog(providers, liveModels, modelsDev);

  return { current: defaultChatModel(catalog), providers: catalog };
}

/** True when a turn can run: hosted providers need a saved key, local ones do not. */
export async function hasChatCredential(
  db: Database,
  userId: string,
  provider: string,
): Promise<boolean> {
  if (isLocalProvider(provider)) return true;
  return (await findAiProvider(db, userId, provider)) !== null;
}

/**
 * Whether a selected model supports reasoning. Uses the cached live metadata
 * when present, fetches it for providers whose live answer carries reasoning
 * (OpenRouter, local runtimes), then falls back to cards and models.dev. Any
 * lookup failure means the effort is ignored rather than sent blindly.
 */
export async function modelSupportsReasoning(
  db: Database,
  userId: string,
  provider: string,
  model: string,
): Promise<boolean> {
  if (!isSupportedProvider(provider)) return false;
  const providerId = CATALOG_PROVIDER[provider];
  let info: ModelInfo | undefined;
  const cached = modelCache.get(modelCacheKey(userId, provider));
  if (cached !== undefined && cached.models.length > 0) {
    info = findFallbackModel(new Map(cached.models.map((entry) => [entry.id, entry])), model);
  }
  if (
    info === undefined &&
    (providerId === ProviderId.OpenRouter || isLocalProvider(provider))
  ) {
    try {
      const live = await liveModelsFor(db, userId, provider);
      if (live !== undefined) {
        info = findFallbackModel(new Map(live.map((entry) => [entry.id, entry])), model);
      }
    } catch (error) {
      logger.warn({ err: error, provider }, 'failed to resolve live model reasoning support');
    }
  }

  let fallback: ModelInfo | undefined;
  try {
    const catalog = await loadModelsDevCatalog([providerId]);
    fallback = findFallbackModel(catalog[providerId], model);
  } catch (error) {
    logger.warn({ err: error, provider }, 'failed to resolve models.dev reasoning support');
  }
  return reasoningSupportFor(provider, model, info, fallback);
}

/**
 * Builds a chat runtime with the user's own key. Nothing falls back to the
 * deployment environment, so a missing key is a user-facing configuration error.
 */
export async function modelRuntimeFor(
  db: Database,
  userId: string,
  provider: string,
): Promise<ModelRuntime> {
  if (!isSupportedProvider(provider)) {
    throw new Error(`Unsupported provider: ${provider}`);
  }
  const credential = await credentialFor(db, userId, provider);
  if (credential === null && !isLocalProvider(provider)) {
    throw new Error(`No API key saved for ${provider}. Add one in Settings > Providers.`);
  }
  const baseUrl =
    credential?.baseUrl ??
    providerEndpoint(provider) ??
    getProviderCard(CATALOG_PROVIDER[provider])?.defaultBaseUrl;
  if (baseUrl === undefined) {
    throw new Error(`No endpoint configured for ${provider}`);
  }
  return ModelRuntime.create({
    provider: CATALOG_PROVIDER[provider],
    apiKey: credential?.apiKey ?? '',
    baseUrl,
  });
}

/**
 * Builds a chat model with the user's own key. Nothing falls back to the
 * deployment environment, so a missing key is a user-facing configuration error.
 */
export async function chatModelFor(
  db: Database,
  userId: string,
  provider: string,
  model: string,
  parameters: Record<string, unknown> = {},
): Promise<BaseChatModel> {
  const credential = await credentialFor(db, userId, provider);
  if (credential === null && !isLocalProvider(provider)) {
    throw new Error(`No API key saved for ${provider}. Add one in Settings > Providers.`);
  }

  return createChatModel(provider, model, {
    ...parameters,
    ...(credential === null
      ? {}
      : {
          apiKey: credential.apiKey,
          ...(credential.baseUrl === undefined ? {} : { baseUrl: credential.baseUrl }),
        }),
  });
}
