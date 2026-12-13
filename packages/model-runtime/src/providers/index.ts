import { ProviderId } from '@mera/model-catalog';
import type { AIModelRuntimeFactory } from '../types';
import { createOpenAICompatibleRuntime } from '../core/openaiCompatible';

/**
 * One entry per catalog provider. Typing this as `Record<ProviderId, …>` makes
 * the compiler fail when the catalog grows a provider without a runtime.
 */
export const providerRuntimeFactories: Record<ProviderId, AIModelRuntimeFactory> = {
  [ProviderId.Anthropic]: createOpenAICompatibleRuntime({ provider: ProviderId.Anthropic }),
  [ProviderId.DeepSeek]: createOpenAICompatibleRuntime({ provider: ProviderId.DeepSeek }),
  [ProviderId.Google]: createOpenAICompatibleRuntime({ provider: ProviderId.Google }),
  [ProviderId.Ollama]: createOpenAICompatibleRuntime({ provider: ProviderId.Ollama }),
  [ProviderId.OpenAI]: createOpenAICompatibleRuntime({ provider: ProviderId.OpenAI }),
  [ProviderId.OpenRouter]: createOpenAICompatibleRuntime({ provider: ProviderId.OpenRouter }),
  [ProviderId.VLLM]: createOpenAICompatibleRuntime({ provider: ProviderId.VLLM }),
};
