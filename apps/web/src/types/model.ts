import type { ModelCatalogResponse } from '@mera/types';

export type { AvailableModel, ModelCatalogResponse, ModelKind, ProviderModels } from '@mera/types';

export type ReasoningEffort = 'high' | 'low' | 'medium';

/** One flattened choice in the composer's model menu (chat models only). */
export interface ChatModelOption {
  model: string;
  /** Human name from the catalog card, else the raw id. */
  name: string;
  provider: string;
  providerLabel: string;
  /** Present only when the model accepts a reasoning-effort override. */
  reasoningEfforts?: ReasoningEffort[];
}

/** What the composer sends with a turn. */
export interface ModelSelection extends ChatModelOption {
  effort?: ReasoningEffort;
}

/** Shape returned by `GET /webapi/models`, kept next to its use sites. */
export type ModelCatalog = ModelCatalogResponse;
