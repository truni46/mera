import type { ErrorRequestHandler, NextFunction, Request, RequestHandler, Response } from 'express';
import { logger } from '../config/logger';

export class ApiError extends Error {
  readonly status: number;
  readonly headers: Record<string, string> | undefined;

  constructor(status: number, message: string, headers?: Record<string, string>) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.headers = headers;
  }
}

/** Wraps an async handler so a rejected promise reaches the error middleware. */
export function asyncHandler(
  handler: (req: Request, res: Response, next: NextFunction) => Promise<void>,
): RequestHandler {
  return (req, res, next) => {
    handler(req, res, next).catch(next);
  };
}

export const notFoundHandler: RequestHandler = (_req, res) => {
  res.status(404).json({ detail: 'Not found' });
};

/**
 * Errors leave as `{ detail }`, which is what the client reads first. FastAPI
 * sends `detail` as an array for validation errors; a single readable string is
 * sent here instead, and the client treats both the same.
 */
export const errorHandler: ErrorRequestHandler = (error, req, res, _next) => {
  if (error instanceof ApiError) {
    if (error.headers) res.set(error.headers);
    res.status(error.status).json({ detail: error.message });
    return;
  }

  logger.error({ err: error, method: req.method, path: req.originalUrl }, 'unhandled error');
  res.status(500).json({ detail: 'Internal server error' });
};
