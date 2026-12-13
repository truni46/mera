import { ProviderId } from '../const/provider';
import type { ProviderCard } from '../types';

const vllm: ProviderCard = {
  defaultBaseUrl: 'http://localhost:8000/v1',
  description:
    'vLLM serves the models you deployed. It needs no API key, and the model list comes from the running server.',
  enabled: true,
  id: ProviderId.VLLM,
  name: 'vLLM',
  showModelFetcher: true,
  url: 'https://docs.vllm.ai',
};

export default vllm;
