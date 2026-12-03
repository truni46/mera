import cors from 'cors';
import express from 'express';
import type { Express, Request, Response } from 'express';
import { API_PREFIX } from '@shared/endpoints';
import { env } from './config/env';
import { errorHandler, notFoundHandler } from './common/errors';
import { agentRoutes } from './modules/agent/routes';
import { authRoutes } from './modules/auth/routes';
import { conversationRoutes } from './modules/conversation/routes';
import { documentRoutes } from './modules/document/routes';
import { folderRoutes } from './modules/folder/routes';
import { messageRoutes } from './modules/message/routes';
import { settingsRoutes } from './modules/settings/routes';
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

  app.use(
    cors({
      origin: [env.frontendUrl, 'http://localhost:5173', ...env.corsOrigins],
      credentials: true,
    }),
  );

  // Must run before any body parser: the proxy needs the untouched stream.
  app.use((req: Request, res: Response, next) => {
    if (!isPythonOwned(req.method, req.path)) {
      next();
      return;
    }
    proxy(req, res, next);
  });

  app.use(express.json());
  app.use(express.urlencoded({ extended: false }));

  app.get(`${API_PREFIX}/health`, async (_req: Request, res: Response) => {
    const dbUp = await checkDb();
    res.status(dbUp ? 200 : 503).json({
      status: dbUp ? 'ok' : 'degraded',
      timestamp: new Date().toISOString(),
      db: dbUp ? 'connected' : 'disconnected',
    });
  });

  app.use(`${API_PREFIX}/auth`, authRoutes);
  app.use(`${API_PREFIX}/settings`, settingsRoutes);
  app.use(`${API_PREFIX}/conversations`, conversationRoutes);
  app.use(`${API_PREFIX}/messages`, messageRoutes);
  app.use(`${API_PREFIX}/knowledge`, documentRoutes);
  app.use(`${API_PREFIX}/folders`, folderRoutes);
  app.use(`${API_PREFIX}/agents`, agentRoutes);

  app.use(notFoundHandler);
  app.use(errorHandler);

  return app;
}
