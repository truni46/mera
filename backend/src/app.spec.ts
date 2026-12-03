import http from 'node:http';
import type { Server } from 'node:http';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import request from 'supertest';
import { buildApp } from './app';

const SSE_FIRST_DELAY_MS = 120;

let upstream: Server;
let upstreamUrl: string;
let gateway: Server;
let gatewayUrl: string;

const options = (): Parameters<typeof buildApp>[0] => ({
  pythonUrl: upstreamUrl,
  checkDb: async () => true,
});

beforeAll(async () => {
  upstream = http.createServer((req, res) => {
    const url = new URL(req.url ?? '/', 'http://127.0.0.1');

    if (url.pathname === '/api/v1/rag/search') {
      res.writeHead(200, { 'content-type': 'application/json' });
      res.end(
        JSON.stringify({
          authorization: req.headers.authorization ?? null,
          query: url.searchParams.get('query'),
        }),
      );
      return;
    }

    if (url.pathname === '/api/v1/messages/chat/completions') {
      res.writeHead(200, { 'content-type': 'text/event-stream', 'cache-control': 'no-cache' });
      res.write('data: {"chunk":"first"}\n\n');
      setTimeout(() => {
        res.write('data: {"done":true}\n\n');
        res.end();
      }, SSE_FIRST_DELAY_MS);
      return;
    }

    if (url.pathname === '/api/v1/folders/contents') {
      res.writeHead(200, { 'content-type': 'application/json' });
      res.end(JSON.stringify({ parentId: url.searchParams.get('parentId') }));
      return;
    }

    if (url.pathname === '/api/v1/memory') {
      res.writeHead(200, { 'content-type': 'application/json' });
      res.end(JSON.stringify({ query: url.searchParams.toString() }));
      return;
    }

    res.writeHead(404, { 'content-type': 'application/json' });
    res.end(JSON.stringify({ detail: 'missing upstream' }));
  });

  await new Promise<void>((resolve) => upstream.listen(0, '127.0.0.1', resolve));
  const upstreamAddress = upstream.address();
  if (upstreamAddress === null || typeof upstreamAddress === 'string') {
    throw new Error('upstream did not bind to a port');
  }
  upstreamUrl = `http://127.0.0.1:${upstreamAddress.port}`;

  gateway = buildApp({ pythonUrl: upstreamUrl, checkDb: async () => true }).listen(0, '127.0.0.1');
  await new Promise<void>((resolve) => gateway.once('listening', resolve));
  const gatewayAddress = gateway.address();
  if (gatewayAddress === null || typeof gatewayAddress === 'string') {
    throw new Error('gateway did not bind to a port');
  }
  gatewayUrl = `http://127.0.0.1:${gatewayAddress.port}`;
});

afterAll(async () => {
  await Promise.all([
    new Promise<void>((resolve) => upstream.close(() => resolve())),
    new Promise<void>((resolve) => gateway.close(() => resolve())),
  ]);
});

describe('python proxy', () => {
  it('forwards the response body and the Authorization header', async () => {
    const res = await request(buildApp(options()))
      .get('/api/v1/rag/search?query=hello')
      .set('Authorization', 'Bearer demo-token');

    expect(res.status).toBe(200);
    expect(res.body).toEqual({ authorization: 'Bearer demo-token', query: 'hello' });
  });

  it('forwards the query string', async () => {
    const res = await request(buildApp(options())).get('/api/v1/memory?limit=5&offset=2');

    expect(res.body).toEqual({ query: 'limit=5&offset=2' });
  });

  it('passes an upstream error status and body through unchanged', async () => {
    const res = await request(buildApp(options())).get('/api/v1/rag/unknown');

    expect(res.status).toBe(404);
    expect(res.body).toEqual({ detail: 'missing upstream' });
  });

  it('streams text/event-stream instead of buffering it', async () => {
    const startedAt = Date.now();
    let firstChunkAt = 0;

    const body = await new Promise<string>((resolve, reject) => {
      const req = http.get(`${gatewayUrl}/api/v1/messages/chat/completions`, (res) => {
        let acc = '';
        res.on('data', (chunk: Buffer) => {
          if (firstChunkAt === 0) firstChunkAt = Date.now();
          acc += chunk.toString('utf8');
        });
        res.on('end', () => resolve(acc));
      });
      req.on('error', reject);
    });
    const finishedAt = Date.now();

    expect(body).toContain('"chunk":"first"');
    expect(body).toContain('"done":true');
    // The first event has to reach the client well before the upstream closes,
    // otherwise the gateway buffered the whole stream.
    expect(firstChunkAt - startedAt).toBeLessThan(finishedAt - startedAt - SSE_FIRST_DELAY_MS / 2);
  });

  it('returns 502 when the upstream is unreachable', async () => {
    const res = await request(buildApp({ pythonUrl: 'http://127.0.0.1:1' })).get(
      '/api/v1/rag/search',
    );

    expect(res.status).toBe(502);
    expect(res.body).toEqual({ detail: 'Upstream service unavailable' });
  });

  it('does not proxy routes the gateway now owns', async () => {
    const res = await request(buildApp(options())).get('/api/v1/auth/me');

    // Answered by the gateway's own auth guard, not by the stub upstream.
    expect(res.status).toBe(401);
    expect(res.body).toEqual({ detail: 'Could not validate credentials' });
  });

  it('still proxies chat completions while message history is native', async () => {
    // `POST /messages/chat/completions` stays with Python; the proxy table keeps
    // the `/messages` prefix and `nativeRoutes` carves out only the history read.
    const proxied = await request(buildApp(options())).post('/api/v1/messages/chat/completions');

    expect(proxied.status).toBe(200);
    expect(proxied.headers['content-type']).toContain('text/event-stream');
    expect(proxied.text).toContain('"chunk":"first"');
  });

  it('carves out the folder and document routes that moved', async () => {
    const cases = [
      ['get', '/api/v1/folders/contents'],
      ['patch', '/api/v1/folders/folder-1'],
      ['get', '/api/v1/knowledge/documents'],
      ['get', '/api/v1/knowledge/documents/doc-1'],
      ['patch', '/api/v1/knowledge/documents/doc-1'],
    ] as const;

    for (const [method, path] of cases) {
      const res = await request(buildApp(options()))[method](path);
      // Answered by the gateway's auth guard, not by the stub upstream.
      expect(res.status, `${method} ${path}`).toBe(401);
    }
  });
});

describe('native routes', () => {
  it('reports healthy when the database answers', async () => {
    const res = await request(buildApp({ checkDb: async () => true })).get('/api/v1/health');

    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ status: 'ok', db: 'connected' });
  });

  it('reports 503 when the database does not answer', async () => {
    const res = await request(buildApp({ checkDb: async () => false })).get('/api/v1/health');

    expect(res.status).toBe(503);
    expect(res.body).toMatchObject({ status: 'degraded', db: 'disconnected' });
  });

  it('answers 404 with the FastAPI-shaped error body', async () => {
    const res = await request(buildApp({ checkDb: async () => true })).get('/nope');

    expect(res.status).toBe(404);
    expect(res.body).toEqual({ detail: 'Not found' });
  });
});
