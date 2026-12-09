import { Hono, type MiddlewareHandler } from 'hono';
import type { ContentfulStatusCode } from 'hono/utils/http-status';

import { errorBody, ok } from './envelope';
import { REST_ERROR, RestError } from './errors';
import { scalarHtml } from './scalar';
import { openApiDocument } from './spec';

/** The authenticated account the REST layer works with. */
export interface OpenApiUser {
  id: string;
  email: string;
  fullName: string | null;
}

/** Everything the REST app needs from the host, so the package stays DB-free. */
export interface OpenApiDeps {
  checkDatabase: () => Promise<boolean>;
  resolveApiKey: (rawKey: string) => Promise<OpenApiUser | null>;
}

export interface OpenApiEnv {
  Variables: {
    user: OpenApiUser;
    requestId: string | undefined;
  };
}

/** Public REST app at `/api/v1`: envelope, API-key auth and the OpenAPI document. */
export function createRestApp(deps: OpenApiDeps): Hono<OpenApiEnv> {
  const app = new Hono<OpenApiEnv>().basePath('/api/v1');

  app.onError((err, c) => {
    const requestId = c.get('requestId');
    if (err instanceof RestError) {
      return c.json(
        errorBody(err.code, err.message, err.details, requestId),
        err.status as ContentfulStatusCode,
      );
    }
    return c.json(
      errorBody(REST_ERROR.INTERNAL_ERROR, 'Internal server error', undefined, requestId),
      500,
    );
  });

  app.notFound((c) =>
    c.json(errorBody(REST_ERROR.NOT_FOUND, 'Not found', undefined, c.get('requestId')), 404),
  );

  const requireApiKey: MiddlewareHandler<OpenApiEnv> = async (c, next) => {
    const requestId = c.get('requestId');
    const raw = c.req.header('x-api-key') ?? '';
    if (raw === '') {
      return c.json(errorBody(REST_ERROR.UNAUTHORIZED, 'Missing API key', undefined, requestId), 401);
    }
    const user = await deps.resolveApiKey(raw);
    if (user === null) {
      return c.json(errorBody(REST_ERROR.UNAUTHORIZED, 'Invalid API key', undefined, requestId), 401);
    }
    c.set('user', user);
    await next();
  };

  app.get('/health', async (c) => {
    const dbUp = await deps.checkDatabase();
    return c.json(
      ok({ status: dbUp ? 'ok' : 'degraded', db: dbUp ? 'connected' : 'disconnected' }),
      dbUp ? 200 : 503,
    );
  });

  app.get('/openapi.json', (c) => c.json(openApiDocument()));
  app.get('/docs', (c) => c.html(scalarHtml('/api/v1/openapi.json')));

  app.get('/me', requireApiKey, (c) => c.json(ok(c.get('user'))));

  return app;
}
