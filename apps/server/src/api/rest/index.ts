import { Hono } from 'hono';

// Public REST `/api/v1` (`@mera/openapi`) lands in Phase 6. The legacy Express
// app still owns `/api/v1` during the migration, so this is not mounted yet.
export const rest = new Hono();

rest.all('/*', (c) => c.json({ detail: 'Public REST not mounted yet' }, 501));
