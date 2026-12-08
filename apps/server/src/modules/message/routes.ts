import { Router } from 'express';
import { asyncHandler } from '../../common/errors';
import { requireAuth } from '../../common/deps';
import { chatCompletions, history } from './controller';

/**
 * Conversation history plus the SSE chat completion turn. The completion runs
 * through `@mera/agent-runtime` (see `chat.ts`) and streams back to the client.
 */
export const messageRoutes = Router();

messageRoutes.use(requireAuth);
messageRoutes.post('/chat/completions', asyncHandler(chatCompletions));
messageRoutes.get('/:conversationId', asyncHandler(history));
