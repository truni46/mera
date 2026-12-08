export interface Agent {
  id: string;
  name: string;
  description?: string | null;
  instructions?: string | null;
  provider: string;
  model: string;
  modelParameters?: Record<string, unknown> | null;
  tools?: string[] | null;
  accessLevel?: number | null;
  recursionLimit?: number | null;
  authorId?: string | null;
  createdAt?: string | null;
  updatedAt?: string | null;
}

export interface AgentRunResult {
  content: string;
  steps: number;
  model: string;
}
