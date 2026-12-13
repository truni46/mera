export type ReasoningEffort = 'high' | 'low' | 'medium';

/** One choice in the composer's model menu; produced by the server. */
export interface ChatModelOption {
  label: string;
  model: string;
  provider: string;
  /** Present only when the model accepts a reasoning-effort override. */
  reasoningEfforts?: ReasoningEffort[];
}

export interface ChatModelCatalog {
  current: { model: string; provider: string };
  models: ChatModelOption[];
}

/** What the composer sends with a turn. */
export interface ModelSelection {
  effort?: ReasoningEffort;
  label: string;
  model: string;
  provider: string;
  reasoningEfforts?: ReasoningEffort[];
}
