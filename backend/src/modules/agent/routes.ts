import { Router } from 'express';
import { asyncHandler } from '../../common/errors';
import { requireAuth } from '../../common/deps';
import { create, getOne, list, patch, remove, run, stream } from './controller';

/**
 * Agent configuration and the single-agent run loop, on LangGraph.js. Python's
 * task-oriented `/agents/tasks*` routes still exist and are untouched.
 */
export const agentRoutes = Router();

agentRoutes.use(requireAuth);
agentRoutes.get('/', asyncHandler(list));
agentRoutes.post('/', asyncHandler(create));
agentRoutes.get('/:agentId', asyncHandler(getOne));
agentRoutes.patch('/:agentId', asyncHandler(patch));
agentRoutes.delete('/:agentId', asyncHandler(remove));
agentRoutes.post('/:agentId/run', asyncHandler(run));
agentRoutes.post('/:agentId/stream', asyncHandler(stream));
