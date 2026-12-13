import { ProviderId } from '../const/provider';
import type { ProviderCard } from '../types';

const openai: ProviderCard = {
  apiKeyUrl: 'https://platform.openai.com/api-keys',
  defaultBaseUrl: 'https://api.openai.com/v1',
  description:
    'OpenAI builds the GPT family. Models are fetched live because the catalogue changes faster than a bundled list.',
  enabled: true,
  id: ProviderId.OpenAI,
  name: 'OpenAI',
  showModelFetcher: true,
  url: 'https://openai.com',
};

export default openai;
