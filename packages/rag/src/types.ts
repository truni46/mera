export interface Chunk {
  index: number;
  text: string;
}

export interface ChunkOptions {
  /** Target chunk size in characters. */
  overlap: number;
  size: number;
}
