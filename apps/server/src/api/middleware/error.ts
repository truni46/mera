import type { ErrorHandler } from 'hono';
import { HTTPException } from 'hono/http-exception';
import { logger } from '../../config/logger';

/**
 * Bắt lỗi cho bề mặt Hono. `HTTPException` giữ status; còn lại trả 500 và log.
 * Định dạng `{ detail }` khớp với Express legacy trong giai đoạn chuyển tiếp.
 */
export const onError: ErrorHandler = (err, c) => {
  if (err instanceof HTTPException) {
    return c.json({ detail: err.message }, err.status);
  }

  logger.error({ err, requestId: c.get('requestId') }, 'hono unhandled error');
  return c.json({ detail: 'Internal server error' }, 500);
};
