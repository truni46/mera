import { z } from 'zod';
import type { ConversationSummary } from '@mera/types';

export const createBody = z.object({
  title: z.string().optional(),
});

export const updateBody = z.object({
  title: z.string().optional(),
});

export type CreateConversationInput = z.infer<typeof createBody>;
export type UpdateConversationInput = z.infer<typeof updateBody>;

export interface ConversationUpdates {
  title?: string;
}

export type Conversation = ConversationSummary;
