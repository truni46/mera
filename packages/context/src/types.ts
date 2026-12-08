/** A retrieved chunk as the context builder consumes it (engine-agnostic). */
export interface KnowledgeContextChunk {
  filename: string;
  pageIndex?: number | null;
  text: string;
}
