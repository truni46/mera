/** What a model can do. Chat is the composer's default; the rest are callable too. */
export type ModelKind = 'chat' | 'embedding' | 'image' | 'audio' | 'rerank' | 'other';

/** Canonical reasoning levels; `none` turns reasoning off. */
export const REASONING_EFFORTS = [
  'none',
  'minimal',
  'low',
  'medium',
  'high',
  'xhigh',
  'max',
] as const;

export type ReasoningEffort = (typeof REASONING_EFFORTS)[number];

/** How the composer should expose reasoning for one model. */
export interface ModelReasoning {
  /** `effort` shows a draggable level slider, `toggle` shows an on/off switch. */
  mode: 'effort' | 'toggle';
  /** Enabled levels the model accepts, ordered from lowest to highest. */
  efforts: ReasoningEffort[];
  /** Whether the model accepts an explicit off (`none`) selection. */
  canDisable: boolean;
  /** Selection used before the user changes it. */
  defaultEffort: ReasoningEffort;
}

/** A content channel a model can read or produce. */
export type ModelModality = 'text' | 'image' | 'audio' | 'video' | 'file';

export interface ModelModalities {
  input: ModelModality[];
  output: ModelModality[];
}

/** Per-million-token rates; a missing rate is unknown, never free. */
export interface ModelPriceSummary {
  cachedInput?: number;
  currency: 'CNY' | 'USD';
  input?: number;
  output?: number;
}

/** One model available to the signed-in user. */
export interface AvailableModel {
  id: string;
  /** Human name for the menu; the id when nothing better is known. */
  name: string;
  /** Present when the model supports a reasoning control. */
  reasoning?: ModelReasoning;
  type: ModelKind;
  contextWindowTokens?: number;
  modalities?: ModelModalities;
  maxOutput?: number;
  pricing?: ModelPriceSummary;
  /** ISO date (`YYYY-MM-DD`) the model was released. */
  releasedAt?: string;
}

/** Every model of one provider, listed in provider order. */
export interface ProviderModels {
  label: string;
  models: AvailableModel[];
  provider: string;
}

/** `GET /webapi/models`: everything the user can call, plus the composer default. */
export interface ModelCatalogResponse {
  /** Default chat model, or null when the user saved no provider key. */
  current: { model: string; provider: string } | null;
  providers: ProviderModels[];
}
