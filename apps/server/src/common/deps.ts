import type { NextFunction, Request, Response } from 'express';
import { fromNodeHeaders } from '@mera/auth';
import { ApiError } from './errors';
import { auth } from '../auth';

declare global {
  namespace Express {
    interface Request {
      currentUser?: CurrentUser;
    }
  }
}

export interface CurrentUser {
  id: string;
  email: string;
  username: string | null;
  fullName: string | null;
  role: string | null;
}

function unauthorized(): ApiError {
  return new ApiError(401, 'Could not validate credentials', { 'WWW-Authenticate': 'Bearer' });
}

/** Resolves the Better Auth session and attaches the current user. */
export async function requireAuth(req: Request, _res: Response, next: NextFunction): Promise<void> {
  try {
    const session = await auth.api.getSession({ headers: fromNodeHeaders(req.headers) });
    if (session === null) {
      next(unauthorized());
      return;
    }

    req.currentUser = {
      id: session.user.id,
      email: session.user.email,
      username: (session.user.username as string | null | undefined) ?? null,
      fullName: session.user.name ?? null,
      role: (session.user.role as string | null | undefined) ?? null,
    };
    next();
  } catch (error) {
    next(error);
  }
}

/** Reads the user attached by `requireAuth`. Throws if the route forgot the middleware. */
export function currentUser(req: Request): CurrentUser {
  if (req.currentUser === undefined) {
    throw new Error('currentUser() called on a route without requireAuth');
  }
  return req.currentUser;
}
