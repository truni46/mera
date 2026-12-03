import http from 'node:http';
import type { Request, RequestHandler, Response } from 'express';
import { logger } from '../config/logger';

/**
 * Routes still served by the Python service. Entries are removed one by one as
 * modules are ported; everything not listed here is handled natively.
 */
export const pythonOwnedPrefixes = [
  '/api/v1/auth',
  '/api/v1/projects',
  '/api/v1/conversations',
  '/api/v1/messages',
  '/api/v1/settings',
  '/api/v1/knowledge',
  '/api/v1/folders',
  '/api/v1/rag',
  '/api/v1/memory',
  '/api/v1/agents',
  '/api/v1/quota',
] as const;

export function isPythonOwned(pathname: string): boolean {
  return pythonOwnedPrefixes.some(
    (prefix) => pathname === prefix || pathname.startsWith(`${prefix}/`),
  );
}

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
