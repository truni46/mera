import type { ModelModality } from '@mera/types';
import type { ProviderId } from './const/provider';

export type { ModelModality } from '@mera/types';

export type ModelType = 'chat' | 'embedding';

export type ModelAbility =
  | 'functionCall'
  | 'reasoning'
  | 'search'
  | 'structuredOutput'
  | 'vision';

export type ModelPriceUnit = 'millionTokens';

export interface ModelPrice {
  /** What is being billed, e.g. `textInput`, `textOutput`, `textInput_cacheRead`. */
  name: string;
  /** Price per `unit`, in `ModelPricing.currency`. */
  rate: number;
  unit: ModelPriceUnit;
}

export interface ModelPricing {
  currency: 'CNY' | 'USD';
  units: ModelPrice[];
}

/** Static description of a model. Behavior lives in the runtime, never here. */
export interface ModelCard {
  abilities?: ModelAbility[];
  contextWindowTokens?: number;
  description?: string;
  displayName: string;
  enabled?: boolean;
  id: string;
  /** Channels the model accepts; defaults to text when omitted. */
  inputModalities?: ModelModality[];
  maxOutput?: number;
  /** Channels the model returns; defaults to text when omitted. */
  outputModalities?: ModelModality[];
  pricing?: ModelPricing;
  providerId: ProviderId;
  releasedAt?: string;
  type: ModelType;
}

/** Static description of a provider: who it is and where it answers. */
export interface ProviderCard {
  apiKeyUrl?: string;
  /** Endpoint used when the user has not overridden it. */
  defaultBaseUrl: string;
  description?: string;
  enabled?: boolean;
  id: ProviderId;
  name: string;
  /** Fetch the live model list from the provider instead of trusting the static cards. */
  showModelFetcher?: boolean;
  url?: string;
}
