import { ProviderId } from '../const/provider';
import type { ModelCard } from '../types';

// Source: https://ai.google.dev/gemini-api/docs/models
const googleModels: ModelCard[] = [
  {
    abilities: ['functionCall', 'reasoning', 'search', 'structuredOutput', 'vision'],
    contextWindowTokens: 1_048_576,
    description:
      "Gemini 2.5 Flash is Google's price-performance model for high-volume multimodal work.",
    displayName: 'Gemini 2.5 Flash',
    enabled: true,
    id: 'gemini-2.5-flash',
    inputModalities: ['text', 'image', 'audio', 'video'],
    maxOutput: 65_536,
    outputModalities: ['text'],
    pricing: {
      currency: 'USD',
      units: [
        { name: 'textInput_cacheRead', rate: 0.075, unit: 'millionTokens' },
        { name: 'textInput', rate: 0.3, unit: 'millionTokens' },
        { name: 'textOutput', rate: 2.5, unit: 'millionTokens' },
      ],
    },
    providerId: ProviderId.Google,
    releasedAt: '2025-06-17',
    type: 'chat',
  },
  {
    abilities: ['functionCall', 'reasoning', 'search', 'structuredOutput', 'vision'],
    contextWindowTokens: 1_048_576,
    description:
      'Gemini 2.5 Pro is the flagship reasoning model of the Gemini 2.5 family with a 1M-token context.',
    displayName: 'Gemini 2.5 Pro',
    enabled: true,
    id: 'gemini-2.5-pro',
    inputModalities: ['text', 'image', 'audio', 'video'],
    maxOutput: 65_536,
    outputModalities: ['text'],
    pricing: {
      currency: 'USD',
      units: [
        { name: 'textInput_cacheRead', rate: 0.31, unit: 'millionTokens' },
        { name: 'textInput', rate: 1.25, unit: 'millionTokens' },
        { name: 'textOutput', rate: 10, unit: 'millionTokens' },
      ],
    },
    providerId: ProviderId.Google,
    releasedAt: '2025-06-17',
    type: 'chat',
  },
];

export default googleModels;
