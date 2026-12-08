import { Hono } from 'hono';
import { onError } from './middleware/error';
import { requestId } from './middleware/requestId';
import { auth } from './auth';
import { trpc } from './trpc';
import { webapi } from './webapi';

/**
 * Vỏ Hono cho các bề mặt API mới. Ba bề mặt theo transport:
 * - `/trpc`   — tRPC nội bộ
 * - `/webapi` — REST đặc thù (SSE/file/health/webhook)
 * - `/api/auth/*` — Better Auth
 * Public REST (`/api/v1`) chưa mount: Express legacy còn giữ đường dẫn đó.
 */
export function buildApi(): Hono {
  const api = new Hono();

  api.use('*', requestId());
  api.onError(onError);
  api.notFound((c) => c.json({ detail: 'Not found' }, 404));

  api.route('/trpc', trpc);
  api.route('/webapi', webapi);
  api.route('/api/auth', auth);

  return api;
}
