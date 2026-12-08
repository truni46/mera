import { Router } from 'express';
import { asyncHandler } from '../../common/errors';
import { requireAuth } from '../../common/deps';
import { create, getOne, list, patch, remove } from './controller';

export const conversationRoutes = Router();

conversationRoutes.use(requireAuth);
conversationRoutes.get('/', asyncHandler(list));
conversationRoutes.post('/', asyncHandler(create));
conversationRoutes.get('/:conversationId', asyncHandler(getOne));
conversationRoutes.patch('/:conversationId', asyncHandler(patch));
conversationRoutes.delete('/:conversationId', asyncHandler(remove));
