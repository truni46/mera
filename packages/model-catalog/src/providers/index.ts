import type { ProviderId } from '../const/provider';
import type { ProviderCard } from '../types';
import anthropic from './anthropic';
import deepseek from './deepseek';
import google from './google';
import ollama from './ollama';
import openai from './openai';
import openrouter from './openrouter';
import vllm from './vllm';

export const providerCards: ProviderCard[] = [
  openai,
  anthropic,
  deepseek,
  openrouter,
  google,
  ollama,
  vllm,
];

export const getProviderCard = (id: ProviderId): ProviderCard | undefined =>
  providerCards.find((provider) => provider.id === id);
