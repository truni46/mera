import { z } from 'zod';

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

/** Body of `POST /messages/chat/completions` (SSE). */
export const chatBody = z.object({
  message: z.string().min(1),
  conversationId: z.string().nullable().optional(),
  documentIds: z.array(z.string()).optional(),
});

export const HISTORY_LIMIT = 100;
export const HISTORY_OFFSET = 0;
