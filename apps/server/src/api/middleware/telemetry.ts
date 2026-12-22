import { createMiddleware } from 'hono/factory';
import { HTTPException } from 'hono/http-exception';
import { AppError } from '@mera/config';
import { startHttpServerSpan, type Attributes } from '@mera/observability';
import { recordHttpRequest } from '../../common/metrics';

const TRPC_PREFIX = '/trpc/';

interface RouteMetadata {
  attributes: Attributes;
  name: string;
  route: string;
}

function normalizePath(path: string): string {
  return path
    .split('/')
    .map((segment) => {
      if (segment === '') return segment;
      if (
        /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(segment) ||
        /^\d+$/.test(segment) ||
        /^[0-9a-f]{24,}$/i.test(segment)
      ) {
        return ':id';
      }
      return segment;
    })
    .join('/');
}

function trpcMetadata(path: string): RouteMetadata | undefined {
  if (!path.startsWith(TRPC_PREFIX)) return undefined;
  const procedure = path.slice(TRPC_PREFIX.length).split('/')[0] ?? '';
  if (procedure === '') return undefined;

  const parts = procedure.split('.');
  const method = parts.at(-1);
  const service = parts.length > 1 ? parts.slice(0, -1).join('.') : undefined;
  const attributes: Attributes = {
    'rpc.system': 'trpc',
    'rpc.trpc.path': procedure,
    ...(service === undefined ? {} : { 'rpc.service': service }),
    ...(method === undefined ? {} : { 'rpc.method': method }),
  };
  return {
    attributes,
    name: `trpc ${procedure}`,
    route: `trpc/${procedure}`,
  };
}

function routeMetadata(path: string): RouteMetadata {
  const trpc = trpcMetadata(path);
  if (trpc !== undefined) return trpc;
  const route = normalizePath(path);
  return { attributes: {}, name: route, route };
}

function errorStatus(error: unknown): number {
  if (error instanceof AppError) return error.status;
  if (error instanceof HTTPException) return error.status;
  return 500;
}

/**
 * One SERVER span and one duration metric per inbound request. RPC metadata
 * makes tRPC calls searchable without a separate transport-specific span.
 */
export const telemetry = () =>
  createMiddleware(async (c, next) => {
    const method = c.req.method;
    const path = c.req.path;
    const startedAt = performance.now();
    const handle = startHttpServerSpan({
      method,
      path,
      requestId: c.get('requestId'),
    });

    let failure: unknown;
    try {
      await next();
    } catch (error) {
      failure = error;
      throw error;
    } finally {
      const status = failure === undefined ? (c.res?.status ?? 500) : errorStatus(failure);
      const meta = routeMetadata(path);
      recordHttpRequest({
        method,
        route: meta.route,
        status,
        durationMs: performance.now() - startedAt,
      });
      handle.end({
        attributes: meta.attributes,
        error: failure,
        name: `${method} ${meta.name}`,
        route: meta.route,
        status,
      });
    }
  });
