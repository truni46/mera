import type { ModelModality } from '@mera/model-catalog';
import type { ModelReasoning } from '@mera/types';

/** Per-million-token rates in USD, the unit providers quote for card prices. */
export interface ModelInfoPricing {
  cachedInput?: number;
  currency: 'USD';
  input?: number;
  output?: number;
  writeCacheInput?: number;
}

/** One entry of a provider's `GET /models` answer. */
export interface ModelInfo {
  /** The id to send as `model` in a chat payload. */
  id: string;
  /** Unix seconds, when the provider reports it. */
  created?: number;
  /** Owning organisation, e.g. `openai` or `google`. */
  ownedBy?: string;
  /** Channels the model accepts, when the provider publishes them. */
  inputModalities?: ModelModality[];
  /** Channels the model returns, when the provider publishes them. */
  outputModalities?: ModelModality[];
  /** Long context limit, when the provider publishes it. */
  contextWindowTokens?: number;
  maxOutput?: number;
  /** Marketing name, when the provider publishes one. */
  displayName?: string;
  description?: string;
  /** Prices the provider publishes for this model. */
  pricing?: ModelInfoPricing;
  /** Reasoning control the provider publishes for this model. */
  reasoning?: ModelReasoning;
  /** Whether the model supports reasoning; explicit metadata from the provider or catalog. */
  supportsReasoning?: boolean;
  /** ISO date (`YYYY-MM-DD`) the model was released. */
  releasedAt?: string;
}
