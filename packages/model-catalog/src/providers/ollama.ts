import { ProviderId } from '../const/provider';
import type { ProviderCard } from '../types';

const ollama: ProviderCard = {
  defaultBaseUrl: 'http://localhost:11434/v1',
  description:
    'Ollama runs models on your machine. It needs no API key, and the model list is whatever you have pulled.',
  enabled: true,
  id: ProviderId.Ollama,
  name: 'Ollama',
  showModelFetcher: true,
  url: 'https://ollama.com',
};

export default ollama;
