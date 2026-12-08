import { Hono } from 'hono';

// REST surface for things that do not fit tRPC: SSE chat streaming, file
// upload/download, health, webhooks. Only health exists until Phase 5.
export const webapi = new Hono();

webapi.get('/health', (c) => c.json({ status: 'ok', surface: 'webapi' }));
