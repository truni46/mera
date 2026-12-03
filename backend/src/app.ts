import express from 'express';
import type { Express, Request, Response } from 'express';
import { env } from './config/env';
import { checkDatabase } from './modules/system/service';
import { createPythonProxy, isPythonOwned } from './proxy/pythonProxy';

export interface AppOptions {
  pythonUrl?: string;
  checkDb?: () => Promise<boolean>;
}

export function buildApp(options: AppOptions = {}): Express {
  const pythonUrl = new URL(options.pythonUrl ?? env.pythonUrl);
  const checkDb = options.checkDb ?? checkDatabase;
  const proxy = createPythonProxy(pythonUrl);

  const app = express();
  app.disable('x-powered-by');

  // Must run before any body parser: the proxy needs the untouched stream.
  app.use((req: Request, res: Response, next) => {
    if (!isPythonOwned(req.path)) {
      next();
      return;
    }
    proxy(req, res, next);
  });

  app.use(express.json());

  app.get('/api/v1/health', async (_req: Request, res: Response) => {
    const dbUp = await checkDb();
    res.status(dbUp ? 200 : 503).json({
      status: dbUp ? 'ok' : 'degraded',
      timestamp: new Date().toISOString(),
      db: dbUp ? 'connected' : 'disconnected',
    });
  });

  app.use((_req: Request, res: Response) => {
    res.status(404).json({ detail: 'Not found' });
  });

  return app;
}
