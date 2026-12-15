import { ProviderId } from '../const/provider';
import type { ModelCard } from '../types';

// Source: https://docs.anthropic.com/en/docs/about-claude/models
const anthropicModels: ModelCard[] = [
  {
    abilities: ['functionCall', 'reasoning', 'structuredOutput', 'vision'],
    contextWindowTokens: 200_000,
    description:
      "Claude Sonnet 4.5 is Anthropic's balanced model for coding, agents and long-running tasks.",
    displayName: 'Claude Sonnet 4.5',
    enabled: true,
    id: 'claude-sonnet-4-5',
    inputModalities: ['text', 'image'],
    maxOutput: 64_000,
    outputModalities: ['text'],
    pricing: {
      currency: 'USD',
      units: [
        { name: 'textInput_cacheRead', rate: 0.3, unit: 'millionTokens' },
        { name: 'textInput', rate: 3, unit: 'millionTokens' },
        { name: 'textOutput', rate: 15, unit: 'millionTokens' },
      ],
    },
    providerId: ProviderId.Anthropic,
    releasedAt: '2025-09-29',
    type: 'chat',
  },
  {
    abilities: ['functionCall', 'reasoning', 'structuredOutput', 'vision'],
    contextWindowTokens: 200_000,
    description:
      'Claude Haiku 4.5 is the fast, low-cost member of the Claude 4.5 family for everyday agent work.',
    displayName: 'Claude Haiku 4.5',
    enabled: true,
    id: 'claude-haiku-4-5',
    inputModalities: ['text', 'image'],
    maxOutput: 64_000,
    outputModalities: ['text'],
    pricing: {
      currency: 'USD',
      units: [
        { name: 'textInput_cacheRead', rate: 0.1, unit: 'millionTokens' },
        { name: 'textInput', rate: 1, unit: 'millionTokens' },
        { name: 'textOutput', rate: 5, unit: 'millionTokens' },
      ],
    },
    providerId: ProviderId.Anthropic,
    releasedAt: '2025-10-15',
    type: 'chat',
  },
];

export default anthropicModels;
