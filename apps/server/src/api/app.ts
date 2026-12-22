import { Hono } from 'hono';
import { cors } from 'hono/cors';
import { env } from '@mera/config';
import { onError } from './middleware/error';
import { requestId } from './middleware/requestId';
import { telemetry } from './middleware/telemetry';
import { authApi } from './auth';
import { restApp } from './rest';
import { trpc } from './trpc';
import { webapi } from './webapi';

// Hono shell for every API surface: tRPC, the webapi SSE/file routes, Better
// Auth, and `/api/v1` (health now, public REST in Phase 6).
export function buildApi(): Hono {
  const api = new Hono();

  api.use('*', requestId());
  api.use('*', telemetry());
  api.use(
    '*',
    cors({
      origin: [
        env.frontendUrl,
        env.admin.frontendUrl,
        'http://localhost:5173',
        'http://localhost:5174',
        ...env.corsOrigins,
      ],
      credentials: true,
    }),
  );
  api.onError(onError);
  api.notFound((c) => c.json({ detail: 'Not found' }, 404));

  api.route('/trpc', trpc);
  api.route('/webapi', webapi);
  api.route('/api/auth', authApi);
  api.route('/', restApp);

  return api;
}
