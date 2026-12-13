/**
 * Provider ids are the shared key between the catalog and the runtime.
 * The runtime maps each id to a factory; nothing else crosses that boundary.
 */
export const ProviderId = {
  Anthropic: 'anthropic',
  DeepSeek: 'deepseek',
  Google: 'google',
  Ollama: 'ollama',
  OpenAI: 'openai',
  OpenRouter: 'openrouter',
  VLLM: 'vllm',
} as const;

export type ProviderId = (typeof ProviderId)[keyof typeof ProviderId];
