import { ProviderId } from '@mera/model-catalog';
import { providerDebug } from '../../core/debug';
import { createOpenAICompatibleRuntime } from '../../core/openaiCompatible';
import type { OpenAICompatibleFactoryOptions } from '../../core/openaiCompatible';

/**
 * OpenAI speaks the reference wire format, so no field needs normalizing.
 * Model-specific pruning (reasoning models rejecting `temperature`) belongs
 * here once the runtime tracks model capabilities.
 */
export const params = {
  // OpenAI speaks the reference wire body; shared payload and options defaults apply.
  debug: providerDebug(ProviderId.OpenAI),
  provider: ProviderId.OpenAI,
} satisfies OpenAICompatibleFactoryOptions;

export const openaiRuntime = createOpenAICompatibleRuntime(params);

