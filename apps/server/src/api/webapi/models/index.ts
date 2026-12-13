import { Hono } from 'hono';
import { auth } from '../../../auth';
import { db } from '../../../db/client';
import { modelCatalog } from '../../../services/aiProvider';

/**
 * Every model the signed-in user can call, grouped by provider, plus the
 * composer's default. Chat is one kind among several (embedding, image, audio),
 * so the endpoint is not chat-scoped.
 */
export const modelsWebapi = new Hono();

modelsWebapi.get('/', async (c) => {
  const session = await auth.api.getSession({ headers: c.req.raw.headers });
  if (session === null) return c.json({ detail: 'Unauthorized' }, 401);

  // Model metadata changes with provider keys and models.dev; never let a browser cache it.
  c.header('Cache-Control', 'no-store');
  return c.json(await modelCatalog(db, session.user.id));
});
