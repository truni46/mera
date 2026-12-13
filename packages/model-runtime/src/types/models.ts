/** One entry of a provider's `GET /models` answer. */
export interface ModelInfo {
  /** The id to send as `model` in a chat payload. */
  id: string;
  /** Unix seconds, when the provider reports it. */
  created?: number;
  /** Owning organisation, e.g. `openai` or `google`. */
  ownedBy?: string;
}
