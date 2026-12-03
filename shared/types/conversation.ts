export interface ConversationSummary {
  id: string;
  title: string;
  projectId?: string | null;
  userId?: string;
  createdAt?: string | null;
  updatedAt?: string | null;
  metadata?: Record<string, unknown> | null;
}
