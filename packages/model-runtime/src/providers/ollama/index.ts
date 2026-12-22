import { ProviderId } from '@mera/model-catalog';
import { providerDebug } from '../../core/debug';
import { createOpenAICompatibleRuntime } from '../../core/openaiCompatible';
import type { OpenAICompatibleFactoryOptions } from '../../core/openaiCompatible';
import type { ModelInfo } from '../../types';

const SHOW_TIMEOUT_MS = 5_000;

/** `/v1` is the OpenAI-compatible mount; native Ollama routes live at the root. */
const ollamaApiRoot = (endpoint: string): string =>
  endpoint.replace(/\/v1\/?$/, '').replace(/\/+$/, '');

async function showCapabilities(
  root: string,
  model: string,
  signal?: AbortSignal,
): Promise<string[] | undefined> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), SHOW_TIMEOUT_MS);
  const onAbort = (): void => controller.abort();
  signal?.addEventListener('abort', onAbort, { once: true });
  try {
    const response = await fetch(`${root}/api/show`, {
      body: JSON.stringify({ model }),
      headers: { 'Content-Type': 'application/json' },
      method: 'POST',
      signal: controller.signal,
    });
    if (!response.ok) return undefined;
    const body = (await response.json().catch(() => undefined)) as
      | { capabilities?: unknown }
      | undefined;
    return Array.isArray(body?.capabilities)
      ? body.capabilities.filter((entry): entry is string => typeof entry === 'string')
      : undefined;
  } catch {
    return undefined;
  } finally {
    clearTimeout(timer);
    signal?.removeEventListener('abort', onAbort);
  }
}

/**
 * Ollama's `/v1/models` does not say whether a model thinks; `/api/show`
 * reports a `thinking` capability. Unknown answers leave the flag unset.
 */
async function enrichOllamaModels(
  models: ModelInfo[],
  context: { endpoint: string; signal?: AbortSignal },
): Promise<ModelInfo[]> {
  const root = ollamaApiRoot(context.endpoint);
  const enriched = await Promise.all(
    models.map(async (model) => {
      const capabilities = await showCapabilities(root, model.id, context.signal);
      if (capabilities === undefined) return model;
      return { ...model, supportsReasoning: capabilities.includes('thinking') };
    }),
  );
  return enriched;
}

export const params = {
  // Ollama's OpenAI-compatible route uses the shared payload and options defaults.
  debug: providerDebug(ProviderId.Ollama),
  models: {
    afterList: enrichOllamaModels,
  },
  provider: ProviderId.Ollama,
} satisfies OpenAICompatibleFactoryOptions;

export const ollamaRuntime = createOpenAICompatibleRuntime(params);
