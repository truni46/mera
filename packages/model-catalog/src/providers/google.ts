import { ProviderId } from '../const/provider';
import type { ProviderCard } from '../types';

const google: ProviderCard = {
  apiKeyUrl: 'https://aistudio.google.com/apikey',
  // AI Studio keys answer on the OpenAI-compatible surface; the native SDK
  // rejects the same key with API_KEY_INVALID.
  defaultBaseUrl: 'https://generativelanguage.googleapis.com/v1beta/openai/',
  description:
    'Google AI Studio serves the Gemini family through an OpenAI-compatible endpoint, so the same key works for chat and model listing.',
  enabled: true,
  id: ProviderId.Google,
  name: 'Google',
  showModelFetcher: true,
  url: 'https://aistudio.google.com',
};

export default google;
