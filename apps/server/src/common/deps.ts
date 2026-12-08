import type { NextFunction, Request, Response } from 'express';
import jwt from 'jsonwebtoken';
import { env } from '../config/env';
import { logger } from '../config/logger';
import { ApiError } from './errors';
import { findById } from '../modules/auth/repository';
import type { CurrentUser } from '../modules/auth/types';

declare global {
  namespace Express {
    interface Request {
      currentUser?: CurrentUser;
    }
  }
}

function unauthorized(): ApiError {
  return new ApiError(401, 'Could not validate credentials', { 'WWW-Authenticate': 'Bearer' });
}

export async function requireAuth(req: Request, _res: Response, next: NextFunction): Promise<void> {
  const header = req.headers.authorization;
  if (!header?.startsWith('Bearer ')) {
    next(unauthorized());
    return;
  }

  let userId: string;
  try {
    const payload = jwt.verify(header.slice('Bearer '.length).trim(), env.jwt.secret, {
      algorithms: [env.jwt.algorithm],
    });
    if (typeof payload === 'string' || typeof payload.sub !== 'string') {
      next(unauthorized());
      return;
    }
    userId = payload.sub;
  } catch (error) {
    logger.warn({ err: error }, 'jwt verification failed');
    next(unauthorized());
    return;
  }

  const user = await findById(userId);
  if (user === null) {
    next(unauthorized());
    return;
  }

  req.currentUser = user;
  next();
}

/** Reads the user attached by `requireAuth`. Throws if the route forgot the middleware. */
export function currentUser(req: Request): CurrentUser {
  if (req.currentUser === undefined) {
    throw new Error('currentUser() called on a route without requireAuth');
  }
  return req.currentUser;
}
