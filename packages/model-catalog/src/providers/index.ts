import type { ProviderId } from '../const/provider';
import type { ProviderCard } from '../types';
import deepseek from './deepseek';
import openai from './openai';
import openrouter from './openrouter';

export const providerCards: ProviderCard[] = [openai, deepseek, openrouter];

export const getProviderCard = (id: ProviderId): ProviderCard | undefined =>
  providerCards.find((provider) => provider.id === id);
