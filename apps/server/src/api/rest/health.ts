import { Hono } from 'hono';
import { checkDatabase } from '../../modules/system/service';

/**
 * `/api/v1/health` — the DB-aware health check that used to live on the legacy
 * Express app. The Hono host now serves it beside `/webapi/health` (liveness).
 */
export const healthApi = new Hono();

healthApi.get('/', async (c) => {
  const dbUp = await checkDatabase();
  const body = {
    status: dbUp ? 'ok' : 'degraded',
    timestamp: new Date().toISOString(),
    db: dbUp ? 'connected' : 'disconnected',
  };
  return c.json(body, dbUp ? 200 : 503);
});
