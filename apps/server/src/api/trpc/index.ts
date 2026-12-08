import { Hono } from 'hono';

// Mounts `@mera/trpc` in Phase 4; the placeholder keeps `/trpc` reserved so the
// host dispatches it correctly before the real router exists.
export const trpc = new Hono();

trpc.all('/*', (c) => c.json({ detail: 'tRPC not mounted yet' }, 501));
