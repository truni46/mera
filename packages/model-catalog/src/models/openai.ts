import { ProviderId } from '../const/provider';
import type { ModelCard } from '../types';

// Source: https://platform.openai.com/docs/models
const openaiModels: ModelCard[] = [
  {
    abilities: ['functionCall', 'structuredOutput', 'vision'],
    contextWindowTokens: 128_000,
    description:
      'GPT-4o is the omni model of the GPT-4 family: fast text and image understanding at a mid-tier price.',
    displayName: 'GPT-4o',
    enabled: true,
    id: 'gpt-4o',
    inputModalities: ['text', 'image'],
    maxOutput: 16_384,
    outputModalities: ['text'],
    pricing: {
      currency: 'USD',
      units: [
        { name: 'textInput_cacheRead', rate: 1.25, unit: 'millionTokens' },
        { name: 'textInput', rate: 2.5, unit: 'millionTokens' },
        { name: 'textOutput', rate: 10, unit: 'millionTokens' },
      ],
    },
    providerId: ProviderId.OpenAI,
    releasedAt: '2024-05-13',
    type: 'chat',
  },
  {
    abilities: ['functionCall', 'structuredOutput', 'vision'],
    contextWindowTokens: 128_000,
    description:
      'GPT-4o mini is the small, cheap member of the GPT-4o family, built for high-volume text and image tasks.',
    displayName: 'GPT-4o mini',
    enabled: true,
    id: 'gpt-4o-mini',
    inputModalities: ['text', 'image'],
    maxOutput: 16_384,
    outputModalities: ['text'],
    pricing: {
      currency: 'USD',
      units: [
        { name: 'textInput_cacheRead', rate: 0.075, unit: 'millionTokens' },
        { name: 'textInput', rate: 0.15, unit: 'millionTokens' },
        { name: 'textOutput', rate: 0.6, unit: 'millionTokens' },
      ],
    },
    providerId: ProviderId.OpenAI,
    releasedAt: '2024-07-18',
    type: 'chat',
  },
];

export default openaiModels;
