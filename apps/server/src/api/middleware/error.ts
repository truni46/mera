import type { ErrorHandler } from 'hono';
import { HTTPException } from 'hono/http-exception';
import { logger } from '@mera/config';

// HTTPException keeps its status; anything else is a logged 500. The `{ detail }`
// body matches the legacy Express app during the migration.
export const onError: ErrorHandler = (err, c) => {
  if (err instanceof HTTPException) {
    return c.json({ detail: err.message }, err.status);
  }

  logger.error({ err, requestId: c.get('requestId') }, 'hono unhandled error');
  return c.json({ detail: 'Internal server error' }, 500);
};
