import type { ProviderId } from '../const/provider';
import type { ModelCard } from '../types';
import anthropic from './anthropic';
import deepseek from './deepseek';
import google from './google';
import openai from './openai';
import openrouter from './openrouter';

export const modelCards: ModelCard[] = [
  ...anthropic,
  ...deepseek,
  ...google,
  ...openai,
  ...openrouter,
];

export const listModelCards = (providerId: ProviderId): ModelCard[] =>
  modelCards.filter((model) => model.providerId === providerId);

export const getModelCard = (providerId: ProviderId, modelId: string): ModelCard | undefined =>
  modelCards.find((model) => model.providerId === providerId && model.id === modelId);
