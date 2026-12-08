import { Hono } from 'hono';

/**
 * Public REST `/api/v1` (`@mera/openapi`) — Phase 6. Chưa mount vì Express legacy
 * còn giữ `/api/v1` trong giai đoạn chuyển tiếp.
 */
export const rest = new Hono();

rest.all('/*', (c) => c.json({ detail: 'Public REST not mounted yet' }, 501));
