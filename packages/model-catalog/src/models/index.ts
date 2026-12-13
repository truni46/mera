import type { ProviderId } from '../const/provider';
import type { ModelCard } from '../types';
import deepseek from './deepseek';
import openai from './openai';
import openrouter from './openrouter';

export const modelCards: ModelCard[] = [...deepseek, ...openai, ...openrouter];

export const listModelCards = (providerId: ProviderId): ModelCard[] =>
  modelCards.filter((model) => model.providerId === providerId);

export const getModelCard = (providerId: ProviderId, modelId: string): ModelCard | undefined =>
  modelCards.find((model) => model.providerId === providerId && model.id === modelId);
