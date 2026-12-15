import { ProviderId } from '@mera/model-catalog';
import type { AIModelRuntimeFactory } from '../types';
import { anthropicRuntime } from './anthropic';
import { deepseekRuntime } from './deepseek';
import { googleRuntime } from './google';
import { ollamaRuntime } from './ollama';
import { openaiRuntime } from './openai';
import { openrouterRuntime } from './openrouter';
import { vllmRuntime } from './vllm';

/**
 * One entry per catalog provider, each built by a provider folder that owns its
 * endpoint quirks. Typing this as `Record<ProviderId, …>` makes the compiler
 * fail when the catalog grows a provider without a runtime.
 */
export const providerRuntimeFactories: Record<ProviderId, AIModelRuntimeFactory> = {
  [ProviderId.Anthropic]: anthropicRuntime,
  [ProviderId.DeepSeek]: deepseekRuntime,
  [ProviderId.Google]: googleRuntime,
  [ProviderId.Ollama]: ollamaRuntime,
  [ProviderId.OpenAI]: openaiRuntime,
  [ProviderId.OpenRouter]: openrouterRuntime,
  [ProviderId.VLLM]: vllmRuntime,
};
