import { ProviderId } from '../const/provider';
import type { ModelCard } from '../types';

// Source: https://api-docs.deepseek.com/quick_start/pricing
const deepseekModels: ModelCard[] = [
  {
    abilities: ['functionCall', 'reasoning', 'structuredOutput', 'vision'],
    contextWindowTokens: 1_000_000,
    description:
      'DeepSeek V4.1 Flash is the fast, cost-efficient member of the V4 family with a 1M context window, hybrid thinking and native image understanding.',
    displayName: 'DeepSeek V4.1 Flash',
    enabled: true,
    id: 'deepseek-flash',
    inputModalities: ['text'],
    maxOutput: 393_216,
    outputModalities: ['text'],
    pricing: {
      currency: 'USD',
      units: [
        { name: 'textInput_cacheRead', rate: 0.006, unit: 'millionTokens' },
        { name: 'textInput', rate: 0.3, unit: 'millionTokens' },
        { name: 'textOutput', rate: 1.2, unit: 'millionTokens' },
      ],
    },
    providerId: ProviderId.DeepSeek,
    releasedAt: '2026-09-10',
    type: 'chat',
  },
  {
    abilities: ['functionCall', 'reasoning', 'structuredOutput'],
    contextWindowTokens: 1_048_576,
    description:
      'DeepSeek V4 Flash is the cheap, capable member of the V4 family with a 1M context window and hybrid thinking.',
    displayName: 'DeepSeek V4 Flash',
    enabled: true,
    id: 'deepseek-v4-flash',
    inputModalities: ['text'],
    maxOutput: 393_216,
    outputModalities: ['text'],
    pricing: {
      currency: 'USD',
      units: [
        { name: 'textInput_cacheRead', rate: 0.006, unit: 'millionTokens' },
        { name: 'textInput', rate: 0.3, unit: 'millionTokens' },
        { name: 'textOutput', rate: 1.2, unit: 'millionTokens' },
      ],
    },
    providerId: ProviderId.DeepSeek,
    releasedAt: '2026-07-31',
    type: 'chat',
  },
  {
    abilities: ['functionCall', 'reasoning', 'structuredOutput'],
    contextWindowTokens: 1_048_576,
    description:
      'DeepSeek V4 Pro is the flagship of the V4 family, built for high-intensity reasoning and agentic workflows.',
    displayName: 'DeepSeek V4 Pro',
    enabled: true,
    id: 'deepseek-v4-pro',
    inputModalities: ['text'],
    maxOutput: 393_216,
    outputModalities: ['text'],
    pricing: {
      currency: 'USD',
      units: [
        { name: 'textInput_cacheRead', rate: 0.044, unit: 'millionTokens' },
        { name: 'textInput', rate: 1.32, unit: 'millionTokens' },
        { name: 'textOutput', rate: 3.96, unit: 'millionTokens' },
      ],
    },
    providerId: ProviderId.DeepSeek,
    releasedAt: '2026-08-13',
    type: 'chat',
  },
  {
    abilities: ['functionCall', 'reasoning', 'structuredOutput', 'vision'],
    contextWindowTokens: 1_048_576,
    description:
      'DeepSeek V4 Flash Vision Exp is an experimental multimodal build on V4 Flash, billed at the same rates.',
    displayName: 'DeepSeek V4 Flash Vision Exp',
    enabled: true,
    id: 'deepseek-v4-flash-vision-exp',
    inputModalities: ['text', 'image'],
    maxOutput: 393_216,
    outputModalities: ['text'],
    pricing: {
      currency: 'USD',
      units: [
        { name: 'textInput_cacheRead', rate: 0.006, unit: 'millionTokens' },
        { name: 'textInput', rate: 0.3, unit: 'millionTokens' },
        { name: 'textOutput', rate: 1.2, unit: 'millionTokens' },
      ],
    },
    providerId: ProviderId.DeepSeek,
    releasedAt: '2026-08-21',
    type: 'chat',
  },
];

export default deepseekModels;
