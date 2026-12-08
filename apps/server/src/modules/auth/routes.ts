import { Router } from 'express';
import { asyncHandler } from '../../common/errors';
import { requireAuth } from '../../common/deps';
import { login, me, register } from './controller';

export const authRoutes = Router();

authRoutes.post('/register', asyncHandler(register));
authRoutes.post('/login', asyncHandler(login));
authRoutes.get('/me', requireAuth, me);
