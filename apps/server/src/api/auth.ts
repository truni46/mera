import { Hono } from 'hono';

// Better Auth mounts `auth.handler` here in Phase 4 — cross-cutting infra, not a
// capability.
export const auth = new Hono();

auth.all('/*', (c) => c.json({ detail: 'auth not mounted yet' }, 501));
