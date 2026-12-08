import type { ErrorHandler } from 'hono';
import { HTTPException } from 'hono/http-exception';
import type { ContentfulStatusCode } from 'hono/utils/http-status';
import { AppError, logger } from '@mera/config';

// HTTPException keeps its status; `AppError` (thrown by services) maps to its
// own status; anything else is a logged 500. The `{ detail }` body matches the
// legacy Express app during the migration.
export const onError: ErrorHandler = (err, c) => {
  if (err instanceof HTTPException) {
    return c.json({ detail: err.message }, err.status);
  }

  if (err instanceof AppError) {
    if (err.headers) {
      for (const [key, value] of Object.entries(err.headers)) c.header(key, value);
    }
    return c.json({ detail: err.message }, err.status as ContentfulStatusCode);
  }

  logger.error({ err, requestId: c.get('requestId') }, 'hono unhandled error');
  return c.json({ detail: 'Internal server error' }, 500);
};
