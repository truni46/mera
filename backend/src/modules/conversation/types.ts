import { z } from 'zod';
import type { ConversationSummary } from '@shared/types/conversation';

export const createBody = z.object({
  title: z.string().optional(),
  projectId: z.string().optional(),
});

export const updateBody = z.object({
  title: z.string().optional(),
  projectId: z.string().optional(),
});

export type CreateConversationInput = z.infer<typeof createBody>;
export type UpdateConversationInput = z.infer<typeof updateBody>;

export interface ConversationUpdates {
  title?: string;
  projectId?: string;
}

export type Conversation = ConversationSummary;
