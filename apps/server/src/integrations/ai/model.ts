import { ChatOpenAI } from '@langchain/openai';
import type { BaseChatModel } from '@langchain/core/language_models/chat_models';
import { env } from '@mera/config';
import { logger } from '@mera/config';

/**
 * Every provider goes through the OpenAI-compatible client: Google, Anthropic
 * and Ollama only differ in base URL. Google keys talk to the compatibility
 * endpoint at `generativelanguage.googleapis.com/v1beta/openai/`; the native SDK
 * rejects the same key with `API_KEY_INVALID`.
 */
export const SUPPORTED_PROVIDERS = [
  'openai',
  'anthropic',
  'deepseek',
  'google',
  'openrouter',
  'ollama',
  'vllm',
  'gemini',
] as const;
export type Provider = (typeof SUPPORTED_PROVIDERS)[number];

export function isSupportedProvider(provider: string): provider is Provider {
  return (SUPPORTED_PROVIDERS as readonly string[]).includes(provider);
}

/** `gemini` is the pre-rename id; it still resolves to Google AI Studio. */
export const GOOGLE_OPENAI_BASE_URL = 'https://generativelanguage.googleapis.com/v1beta/openai/';

/** Claude on Anthropic's OpenAI-compatible surface. */
export const ANTHROPIC_OPENAI_BASE_URL = 'https://api.anthropic.com/v1';

/**
 * Ollama and vLLM run locally and ignore the key, so they are usable without a
 * BYOK entry. Every hosted provider needs a key the user saved in Settings.
 */
export const isLocalProvider = (provider: string): boolean =>
  provider === 'ollama' || provider === 'vllm';

/** Endpoint per provider; keys never come from here. */
export function providerEndpoint(provider: Provider): string | undefined {
  switch (provider) {
    case 'openai':
      return undefined;
    case 'anthropic':
      return ANTHROPIC_OPENAI_BASE_URL;
    case 'deepseek':
      return 'https://api.deepseek.com/v1';
    case 'google':
    case 'gemini':
      return GOOGLE_OPENAI_BASE_URL;
    case 'openrouter':
      return env.llm.openrouterBaseUrl;
    case 'ollama':
      return env.llm.ollamaBaseUrl;
    case 'vllm':
      return env.llm.vllmBaseUrl;
  }
}

/** Reasoning efforts the legacy LangChain OpenAI client accepts. */
const isChatOpenAIEffort = (value: unknown): value is 'high' | 'low' | 'medium' =>
  value === 'high' || value === 'low' || value === 'medium';

/**
 * @param parameters.apiKey The user's BYOK key; required for hosted providers.
 * @param parameters.baseUrl Overrides the provider endpoint (self-hosted setups).
 */
export function createChatModel(
  provider: string,
  model: string,
  parameters: Record<string, unknown> = {},
): BaseChatModel {
  if (!isSupportedProvider(provider)) {
    logger.error({ provider }, 'unsupported LLM provider requested');
    throw new Error(`Unsupported provider: ${provider}`);
  }

  const savedKey = typeof parameters.apiKey === 'string' ? parameters.apiKey : '';
  if (savedKey === '' && !isLocalProvider(provider)) {
    throw new Error(`No API key saved for ${provider}`);
  }

  const apiKey = savedKey === '' ? 'EMPTY' : savedKey;
  const baseURL =
    typeof parameters.baseUrl === 'string' && parameters.baseUrl !== ''
      ? parameters.baseUrl
      : providerEndpoint(provider);
  const temperature =
    typeof parameters.temperature === 'number' ? parameters.temperature : undefined;
  // Only OpenAI honours `reasoning_effort`; the other OpenAI-compatible
  // endpoints reject or ignore unknown fields, so the value is dropped there.
  const reasoningEffort =
    provider === 'openai' && isChatOpenAIEffort(parameters.reasoningEffort)
      ? parameters.reasoningEffort
      : undefined;
  // Anthropic's compatibility surface rejects a request without `max_tokens`.
  const maxTokens =
    typeof parameters.maxTokens === 'number'
      ? parameters.maxTokens
      : provider === 'anthropic'
        ? 4096
        : undefined;

  return new ChatOpenAI({
    apiKey,
    model,
    ...(baseURL === undefined ? {} : { configuration: { baseURL } }),
    ...(temperature === undefined ? {} : { temperature }),
    ...(reasoningEffort === undefined ? {} : { reasoningEffort }),
    ...(maxTokens === undefined ? {} : { maxTokens }),
  });
}
