import { ChatOpenAI } from '@langchain/openai';
import type { BaseChatModel } from '@langchain/core/language_models/chat_models';
import { env } from '@mera/config';
import { logger } from '@mera/config';

/**
 * Provider names match `LLM_PROVIDER` in the Python service.
 *
 * Every provider goes through the OpenAI-compatible client, because that is what
 * `server/modules/llm/llmProvider.py` does: `GeminiProvider` and `OllamaProvider`
 * both subclass `BaseOpenAIProvider` and only differ in base URL. Pointing the
 * Gemini native SDK at the same key fails with `API_KEY_INVALID`, so the
 * compatibility endpoint is the one that works.
 */
export const SUPPORTED_PROVIDERS = ['openai', 'gemini', 'openrouter', 'ollama', 'vllm'] as const;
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
    case 'openrouter':
      return { apiKey: env.llm.openrouterApiKey, baseURL: env.llm.openrouterBaseUrl };
    case 'ollama':
      return { apiKey: env.llm.ollamaApiKey, baseURL: env.llm.ollamaBaseUrl };
    case 'vllm':
      return { apiKey: env.llm.vllmApiKey, baseURL: env.llm.vllmBaseUrl };
  }
}

/** Reasoning effort accepted by the OpenAI reasoning models. */
export type ReasoningEffort = 'high' | 'low' | 'medium';

const isReasoningEffort = (value: unknown): value is ReasoningEffort =>
  value === 'high' || value === 'low' || value === 'medium';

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

  const { apiKey: providerKey, baseURL: providerBaseUrl } = providerConfig(provider);
  // BYOK: a key saved by the user wins over the deployment's environment key.
  const apiKey =
    typeof parameters.apiKey === 'string' && parameters.apiKey !== ''
      ? parameters.apiKey
      : providerKey;
  const baseURL =
    typeof parameters.baseUrl === 'string' && parameters.baseUrl !== ''
      ? parameters.baseUrl
      : providerBaseUrl;
  const temperature =
    typeof parameters.temperature === 'number' ? parameters.temperature : undefined;
  // Only OpenAI honours `reasoning_effort`; the other OpenAI-compatible
  // endpoints reject or ignore unknown fields, so the value is dropped there.
  const reasoningEffort =
    provider === 'openai' && isReasoningEffort(parameters.reasoningEffort)
      ? parameters.reasoningEffort
      : undefined;

  return new ChatOpenAI({
    apiKey,
    model,
    ...(baseURL === undefined ? {} : { configuration: { baseURL } }),
    ...(temperature === undefined ? {} : { temperature }),
    ...(reasoningEffort === undefined ? {} : { reasoningEffort }),
  });
}
