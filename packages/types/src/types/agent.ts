export interface Agent {
  id: string;
  name: string;
  description?: string | null;
  instructions?: string | null;
  provider: string;
  model: string;
  modelParameters?: Record<string, unknown> | null;
  tools?: string[] | null;
  visibility?: 'private' | 'public';
  accessLevel?: number | null;
  recursionLimit?: number | null;
  /** Per-agent memory toggle; null falls back to the user's setting. */
  memoryEnabled?: boolean | null;
  authorId?: string | null;
  createdAt?: string | null;
  updatedAt?: string | null;
}

export interface AgentRunResult {
  content: string;
  steps: number;
  model: string;
}
