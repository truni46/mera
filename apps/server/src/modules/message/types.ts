export interface Message {
  id: string;
  conversationId: string;
  role: string | null;
  content: string | null;
  model: string | null;
  parentId: string | null;
  createdAt: string | null;
  metadata: Record<string, unknown> | null;
}

export const HISTORY_LIMIT = 100;
export const HISTORY_OFFSET = 0;
