import { ProviderId } from '../const/provider';
import type { ProviderCard } from '../types';

const anthropic: ProviderCard = {
  apiKeyUrl: 'https://console.anthropic.com/settings/keys',
  // Claude answers on the native Messages API; the runtime speaks that protocol.
  defaultBaseUrl: 'https://api.anthropic.com/v1',
  description:
    'Anthropic serves the Claude family through the Messages API, with native thinking and tool-call blocks.',
  enabled: true,
  id: ProviderId.Anthropic,
  name: 'Anthropic',
  showModelFetcher: true,
  url: 'https://www.anthropic.com',
};

export default anthropic;
