export interface ChatMessage {
  id?: string;
  role: 'user' | 'assistant' | 'system';
  content: string;
  createdAt?: string | null;
  /** Legacy fallback field some older messages use instead of createdAt. */
  timestamp?: string;
  model?: string | null;
  parentId?: string | null;
  metadata?: Record<string, unknown> | null;
  thinking?: string | null;
  thinkingDuration?: number | null;
}
