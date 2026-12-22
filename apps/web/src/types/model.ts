import type {
  ModelCatalogResponse,
  ModelModalities,
  ModelPriceSummary,
  ModelReasoning,
  ReasoningEffort,
} from '@mera/types';

export type {
  AvailableModel,
  ModelCatalogResponse,
  ModelKind,
  ModelModalities,
  ModelPriceSummary,
  ModelReasoning,
  ProviderModels,
  ReasoningEffort,
} from '@mera/types';

/** One flattened choice in the composer's model menu (chat models only). */
export interface ChatModelOption {
  model: string;
  /** Human name from the catalog card, else the raw id. */
  name: string;
  provider: string;
  providerLabel: string;
  /** Present when the model supports a reasoning control. */
  reasoning?: ModelReasoning;
  contextWindowTokens?: number;
  maxOutput?: number;
  modalities?: ModelModalities;
  pricing?: ModelPriceSummary;
  releasedAt?: string;
}

/** What the composer sends with a turn. */
export interface ModelSelection extends ChatModelOption {
  effort?: ReasoningEffort;
}

/** Shape returned by `GET /webapi/models`, kept next to its use sites. */
export type ModelCatalog = ModelCatalogResponse;
