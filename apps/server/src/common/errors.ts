import type { ErrorRequestHandler, NextFunction, Request, RequestHandler, Response } from 'express';
import { AppError, logger } from '@mera/config';

// `ApiError` is the name the server code uses; the class itself lives in
// `@mera/config` so transport layers can map it to their own error shape.
export { AppError as ApiError } from '@mera/config';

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

export const errorHandler: ErrorRequestHandler = (error, req, res, _next) => {
  if (error instanceof AppError) {
    if (error.headers) res.set(error.headers);
    res.status(error.status).json({ detail: error.message });
    return;
  }

  // Upload limit breaches surface from multer; they are client errors, not 500s.
  if (error instanceof Error && error.name === 'MulterError') {
    res.status(400).json({ detail: error.message });
    return;
  }

  logger.error({ err: error, method: req.method, path: req.originalUrl }, 'unhandled error');
  res.status(500).json({ detail: 'Internal server error' });
};
