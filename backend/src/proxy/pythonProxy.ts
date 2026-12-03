import http from 'node:http';
import type { Request, RequestHandler, Response } from 'express';
import { logger } from '../config/logger';

/**
 * Routes still served by the Python service. Entries are removed one by one as
 * modules are ported; everything not listed here is handled natively.
 */
export const pythonOwnedPrefixes = [
  '/api/v1/projects',
  // `POST /messages/chat/completions` is still Python's; `GET /messages/:id` is
  // carved out by `nativeRoutes` below.
  '/api/v1/messages',
  '/api/v1/knowledge',
  '/api/v1/rag',
  '/api/v1/memory',
  // Python keeps the task-oriented agent routes; agent configuration and the
  // LangGraph run loop are native, so the bare `/agents` prefix is not owned.
  '/api/v1/agents/tasks',
  '/api/v1/agents/memories',
  '/api/v1/quota',
] as const;

export function isPythonOwned(method: string, pathname: string): boolean {
  if (nativeRoutes.some((route) => route.method === method && route.pattern.test(pathname))) {
    return false;
  }
  return pythonOwnedPrefixes.some(
    (prefix) => pathname === prefix || pathname.startsWith(`${prefix}/`),
  );
}

interface NativeRoute {
  method: string;
  pattern: RegExp;
}

/**
 * Endpoints carved out of a Python-owned prefix. The prefix table is coarse, so
 * this is what lets a module be ported one endpoint at a time — message history
 * is native while `/messages/chat/completions` still belongs to Python.
 */
const nativeRoutes: NativeRoute[] = [
  { method: 'GET', pattern: /^\/api\/v1\/messages\/[^/]+$/ },
  { method: 'GET', pattern: /^\/api\/v1\/knowledge\/documents$/ },
  { method: 'GET', pattern: /^\/api\/v1\/knowledge\/documents\/[^/]+$/ },
  { method: 'PATCH', pattern: /^\/api\/v1\/knowledge\/documents\/[^/]+$/ },
  { method: 'DELETE', pattern: /^\/api\/v1\/knowledge\/documents\/[^/]+$/ },
];

const HOP_BY_HOP = new Set([
  'connection',
  'keep-alive',
  'proxy-authenticate',
  'proxy-authorization',
  'te',
  'trailer',
  'transfer-encoding',
  'upgrade',
]);

function endToEndHeaders(headers: http.IncomingHttpHeaders): http.OutgoingHttpHeaders {
  const forwarded: http.OutgoingHttpHeaders = {};
  for (const [key, value] of Object.entries(headers)) {
    if (HOP_BY_HOP.has(key.toLowerCase())) continue;
    forwarded[key] = value;
  }
  return forwarded;
}

/**
 * Pipes the raw request and response through untouched. Nothing here reads or
 * parses the body, so multipart uploads, large file downloads and
 * `text/event-stream` responses stream instead of buffering.
 */
export function createPythonProxy(target: URL): RequestHandler {
  const agent = new http.Agent({ keepAlive: true });

  return (req: Request, res: Response) => {
    const upstream = http.request(
      {
        protocol: target.protocol,
        hostname: target.hostname,
        port: target.port,
        method: req.method,
        path: req.originalUrl,
        headers: { ...endToEndHeaders(req.headers), host: target.host },
        agent,
      },
      (upstreamRes) => {
        res.writeHead(upstreamRes.statusCode ?? 502, endToEndHeaders(upstreamRes.headers));
        upstreamRes.pipe(res);
      },
    );

    upstream.on('error', (error: Error) => {
      logger.error(
        { err: error, method: req.method, path: req.originalUrl },
        'python upstream request failed',
      );
      if (res.headersSent) {
        res.end();
        return;
      }
      res.status(502).json({ detail: 'Upstream service unavailable' });
    });

    req.pipe(upstream);
  };
}
