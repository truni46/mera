/**
 * Provider ids are the shared key between the catalog and the runtime.
 * The runtime maps each id to a factory; nothing else crosses that boundary.
 */
export const ProviderId = {
  DeepSeek: 'deepseek',
  OpenAI: 'openai',
  OpenRouter: 'openrouter',
} as const;

export type ProviderId = (typeof ProviderId)[keyof typeof ProviderId];
