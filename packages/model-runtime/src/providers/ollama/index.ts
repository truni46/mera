import { ProviderId } from '@mera/model-catalog';
import { providerDebug } from '../../core/debug';
import { createOpenAICompatibleRuntime } from '../../core/openaiCompatible';
import type { OpenAICompatibleFactoryOptions } from '../../core/openaiCompatible';

/**
 * Ollama serves the OpenAI wire format at `/v1`; the endpoint comes from the
 * caller because it runs locally.
 */
export const params = {
  // Ollama's OpenAI-compatible route uses the shared payload and options defaults.
  debug: providerDebug(ProviderId.Ollama),
  provider: ProviderId.Ollama,
} satisfies OpenAICompatibleFactoryOptions;

export const ollamaRuntime = createOpenAICompatibleRuntime(params);

