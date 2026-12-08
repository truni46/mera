import { Router } from 'express';
import { asyncHandler } from '../../common/errors';
import { requireAuth } from '../../common/deps';
import { readSettings, writeSettings } from './controller';

export const settingsRoutes = Router();

settingsRoutes.use(requireAuth);
settingsRoutes.get('/', asyncHandler(readSettings));
settingsRoutes.put('/', asyncHandler(writeSettings));
