import { Hono } from 'hono';
import { onError } from './middleware/error';
import { requestId } from './middleware/requestId';
import { authApi } from './auth';
import { trpc } from './trpc';
import { webapi } from './webapi';

// Hono shell for the new API surfaces. Public REST (`/api/v1`) stays on the
// legacy Express app during the migration and is not mounted here.
export function buildApi(): Hono {
  const api = new Hono();

  api.use('*', requestId());
  api.onError(onError);
  api.notFound((c) => c.json({ detail: 'Not found' }, 404));

  api.route('/trpc', trpc);
  api.route('/webapi', webapi);
  api.route('/api/auth', authApi);

  return api;
}
