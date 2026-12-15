import { ProviderId } from '../const/provider';
import type { ProviderCard } from '../types';

const openrouter: ProviderCard = {
  apiKeyUrl: 'https://openrouter.ai/keys',
  defaultBaseUrl: 'https://openrouter.ai/api/v1',
  description:
    'OpenRouter is an aggregator that routes one key to many vendors. Model ids are namespaced (`vendor/model`), so the list must be fetched.',
  enabled: true,
  id: ProviderId.OpenRouter,
  name: 'OpenRouter',
  showModelFetcher: true,
  url: 'https://openrouter.ai',
};

export default openrouter;
