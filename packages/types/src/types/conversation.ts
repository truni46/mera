export interface ConversationSummary {
  id: string;
  title: string;
  userId?: string;
  createdAt?: string | null;
  updatedAt?: string | null;
  metadata?: Record<string, unknown> | null;
}
