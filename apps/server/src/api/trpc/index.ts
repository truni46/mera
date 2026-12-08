import { Hono } from 'hono';

/**
 * tRPC — mount `@mera/trpc` tại đây ở Phase 4. Placeholder giữ bề mặt `/trpc`
 * ổn định để host dispatch đúng trước khi router thật xuất hiện.
 */
export const trpc = new Hono();

trpc.all('/*', (c) => c.json({ detail: 'tRPC not mounted yet' }, 501));
