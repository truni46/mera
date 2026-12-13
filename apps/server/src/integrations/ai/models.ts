import { env } from '@mera/config';
import {
  isSupportedProvider,
  SUPPORTED_PROVIDERS,
  type Provider,
  type ReasoningEffort,
} from './model';

/** One choice offered to the composer's model menu. */
export interface ChatModelOption {
  label: string;
  model: string;
  provider: Provider;
  /** Present only when the model accepts a reasoning-effort override. */
  reasoningEfforts?: ReasoningEffort[];
}

export const PROVIDER_LABELS: Record<Provider, string> = {
  gemini: 'Gemini',
  ollama: 'Ollama',
  openai: 'OpenAI',
  openrouter: 'OpenRouter',
  vllm: 'vLLM',
};

const REASONING_EFFORTS: ReasoningEffort[] = ['low', 'medium', 'high'];

/**
 * Only OpenAI reasoning models (o-series, gpt-5) accept `reasoning_effort`.
 * The composer hides the effort menu for everything else.
 */
export const supportsReasoningEffort = (provider: string, model: string): boolean =>
  provider === 'openai' && /^(o\d|gpt-5)/i.test(model);

/**
 * A short list per hosted provider. Ollama and vLLM serve whatever is pulled or
 * deployed locally, and OpenRouter serves namespaced ids, so for those the
 * environment default is the only id we can name.
 */
const KNOWN_MODELS: Record<Provider, string[]> = {
  gemini: ['gemini-2.5-flash', 'gemini-2.5-pro'],
  ollama: [],
  openai: ['gpt-4o-mini', 'gpt-4o'],
  openrouter: [],
  vllm: [],
};

const envHasCredential = (provider: Provider): boolean => {
  switch (provider) {
    case 'openai':
      return env.llm.openaiApiKey !== '';
    case 'gemini':
      return env.llm.geminiApiKey !== '';
    case 'openrouter':
      return env.llm.openrouterApiKey !== '';
    case 'ollama':
      return env.llm.ollamaBaseUrl !== '';
    case 'vllm':
      return env.llm.vllmBaseUrl !== '';
  }
};

/** The environment's own provider always offers its configured model first. */
const modelsFor = (provider: Provider): string[] => {
  const known = KNOWN_MODELS[provider];
  if (env.llm.provider !== provider) return known;

  return [env.llm.model, ...known.filter((model) => model !== env.llm.model)];
};

const toOption = (provider: Provider, model: string): ChatModelOption => ({
  label: `${PROVIDER_LABELS[provider]} / ${model}`,
  model,
  provider,
  ...(supportsReasoningEffort(provider, model)
    ? { reasoningEfforts: [...REASONING_EFFORTS] }
    : {}),
});

/**
 * @param userProviders Providers the user saved a BYOK key for; they are
 * offered even when the deployment has no credential for them.
 */
export function listChatModelOptions(userProviders: readonly string[] = []): ChatModelOption[] {
  const options: ChatModelOption[] = [];

  for (const provider of SUPPORTED_PROVIDERS) {
    if (!envHasCredential(provider) && !userProviders.includes(provider)) continue;

    for (const model of modelsFor(provider)) {
      options.push(toOption(provider, model));
    }
  }

  return options;
}

/** A selection is only accepted if some credential exists and the model is listed. */
export const isChatModelAllowed = (
  provider: string,
  model: string,
  userProviders: readonly string[] = [],
): boolean =>
  isSupportedProvider(provider) &&
  (envHasCredential(provider) || userProviders.includes(provider)) &&
  modelsFor(provider).includes(model);
