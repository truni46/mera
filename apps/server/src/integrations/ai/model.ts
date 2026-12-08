import { ChatOpenAI } from '@langchain/openai';
import type { BaseChatModel } from '@langchain/core/language_models/chat_models';
import { env } from '../../config/env';
import { logger } from '../../config/logger';

/**
 * Provider names match `LLM_PROVIDER` in the Python service.
 *
 * Every provider goes through the OpenAI-compatible client, because that is what
 * `server/modules/llm/llmProvider.py` does: `GeminiProvider` and `OllamaProvider`
 * both subclass `BaseOpenAIProvider` and only differ in base URL. Pointing the
 * Gemini native SDK at the same key fails with `API_KEY_INVALID`, so the
 * compatibility endpoint is the one that works.
 */
export const SUPPORTED_PROVIDERS = ['openai', 'gemini', 'ollama', 'vllm'] as const;
export type Provider = (typeof SUPPORTED_PROVIDERS)[number];

export function isSupportedProvider(provider: string): provider is Provider {
  return (SUPPORTED_PROVIDERS as readonly string[]).includes(provider);
}

const GEMINI_OPENAI_BASE_URL = 'https://generativelanguage.googleapis.com/v1beta/openai/';

interface ProviderConfig {
  apiKey: string;
  baseURL: string | undefined;
}

function providerConfig(provider: Provider): ProviderConfig {
  switch (provider) {
    case 'openai':
      return { apiKey: env.llm.openaiApiKey, baseURL: undefined };
    case 'gemini':
      return { apiKey: env.llm.geminiApiKey, baseURL: GEMINI_OPENAI_BASE_URL };
    case 'ollama':
      return { apiKey: env.llm.ollamaApiKey, baseURL: env.llm.ollamaBaseUrl };
    case 'vllm':
      return { apiKey: env.llm.vllmApiKey, baseURL: env.llm.vllmBaseUrl };
  }
}

/** Credentials come from the environment and are never logged. */
export function createChatModel(
  provider: string,
  model: string,
  parameters: Record<string, unknown> = {},
): BaseChatModel {
  if (!isSupportedProvider(provider)) {
    logger.error({ provider }, 'unsupported LLM provider requested');
    throw new Error(`Unsupported provider: ${provider}`);
  }

  const { apiKey, baseURL } = providerConfig(provider);
  const temperature =
    typeof parameters.temperature === 'number' ? parameters.temperature : undefined;

  return new ChatOpenAI({
    apiKey,
    model,
    ...(baseURL === undefined ? {} : { configuration: { baseURL } }),
    ...(temperature === undefined ? {} : { temperature }),
  });
}
