import { ProviderId } from '@mera/model-catalog';
import { providerDebug } from '../../core/debug';
import { createOpenAICompatibleRuntime } from '../../core/openaiCompatible';
import type { OpenAICompatibleFactoryOptions } from '../../core/openaiCompatible';

/**
 * Gemini's OpenAI-compatibility endpoint maps `reasoning_effort` to its native
 * thinking level or budget, so the shared wire body already fits.
 */
export const params = {
  debug: providerDebug(ProviderId.Google),
  provider: ProviderId.Google,
} satisfies OpenAICompatibleFactoryOptions;

export const googleRuntime = createOpenAICompatibleRuntime(params);
