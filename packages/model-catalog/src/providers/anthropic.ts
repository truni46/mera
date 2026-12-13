import { ProviderId } from '../const/provider';
import type { ProviderCard } from '../types';

const anthropic: ProviderCard = {
  apiKeyUrl: 'https://console.anthropic.com/settings/keys',
  // Claude answers on Anthropic's OpenAI-compatible surface.
  defaultBaseUrl: 'https://api.anthropic.com/v1',
  description:
    'Anthropic serves the Claude family through an OpenAI-compatible endpoint, so the same key works for chat.',
  enabled: true,
  id: ProviderId.Anthropic,
  name: 'Anthropic',
  showModelFetcher: true,
  url: 'https://www.anthropic.com',
};

export default anthropic;
