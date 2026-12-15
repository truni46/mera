import { ProviderId } from '../const/provider';
import type { ProviderCard } from '../types';

const deepseek: ProviderCard = {
  apiKeyUrl: 'https://platform.deepseek.com/api_keys',
  defaultBaseUrl: 'https://api.deepseek.com/v1',
  description:
    'DeepSeek serves the V4 family through an OpenAI-compatible API: 1M context, hybrid thinking, competitive pricing.',
  enabled: true,
  id: ProviderId.DeepSeek,
  name: 'DeepSeek',
  showModelFetcher: true,
  url: 'https://deepseek.com',
};

export default deepseek;
