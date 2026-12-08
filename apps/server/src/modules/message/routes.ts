import { Router } from 'express';
import { asyncHandler } from '../../common/errors';
import { requireAuth } from '../../common/deps';
import { history } from './controller';

/**
 * Only conversation history lives here for now. `POST /messages/chat/completions`
 * is still served by the Python service.
 */
export const messageRoutes = Router();

messageRoutes.use(requireAuth);
messageRoutes.get('/:conversationId', asyncHandler(history));
