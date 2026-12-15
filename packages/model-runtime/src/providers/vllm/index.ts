import { ProviderId } from '@mera/model-catalog';
import { providerDebug } from '../../core/debug';
import { createOpenAICompatibleRuntime } from '../../core/openaiCompatible';
import type { OpenAICompatibleFactoryOptions } from '../../core/openaiCompatible';

/** vLLM exposes the OpenAI wire format for whatever model is deployed. */
export const params = {
  // vLLM follows the OpenAI wire body with default options.
  debug: providerDebug(ProviderId.VLLM),
  provider: ProviderId.VLLM,
} satisfies OpenAICompatibleFactoryOptions;

export const vllmRuntime = createOpenAICompatibleRuntime(params);

