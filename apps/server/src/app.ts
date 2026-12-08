import cors from 'cors';
import express from 'express';
import type { Express, Request, Response } from 'express';
import { API_PREFIX } from '@mera/types';
import { env } from '@mera/config';
import { errorHandler, notFoundHandler } from './common/errors';
import { agentRoutes } from './modules/agent/routes';
import { authRoutes } from './modules/auth/routes';
import { conversationRoutes } from './modules/conversation/routes';
import { documentRoutes } from './modules/document/routes';
import { folderRoutes } from './modules/folder/routes';
import { messageRoutes } from './modules/message/routes';
import { settingsRoutes } from './modules/settings/routes';
import { checkDatabase } from './modules/system/service';

export interface AppOptions {
  checkDb?: () => Promise<boolean>;
}

/**
 * Express legacy app, still owning `/api/v1/*` during the migration. The new
 * API surfaces (`/trpc`, `/webapi`, `/api/auth`) run on Hono alongside it — see
 * `host.ts`. Ported capability by capability to tRPC in Phase 5, then removed.
 */
export function buildApp(options: AppOptions = {}): Express {
  const checkDb = options.checkDb ?? checkDatabase;

  const app = express();
  app.disable('x-powered-by');

  app.use(
    cors({
      origin: [env.frontendUrl, 'http://localhost:5173', ...env.corsOrigins],
      credentials: true,
    }),
  );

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
