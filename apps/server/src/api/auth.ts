import { Hono } from 'hono';

/**
 * Better Auth (Phase 4) mount `auth.handler` tại `/api/auth/*`. Đây là hạ tầng
 * xác thực, không phải một capability.
 */
export const auth = new Hono();

auth.all('/*', (c) => c.json({ detail: 'auth not mounted yet' }, 501));
