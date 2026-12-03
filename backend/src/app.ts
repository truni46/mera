import express from 'express';
import type { Express, Request, Response } from 'express';
import { createUser, findUserByEmail } from './modules/auth/service';
import { registerBody } from './modules/auth/types';

export function buildApp(): Express {
  const app = express();
  app.use(express.json());

  app.get('/api/v1/health', async (_req: Request, res: Response) => {
    const row = await findUserByEmail('health@mera.local');
    res.json({ status: 'ok', found: row !== null });
  });

  app.post('/api/v1/auth/register', async (req: Request, res: Response) => {
    const parsed = registerBody.safeParse(req.body);
    if (!parsed.success) {
      res.status(422).json({ detail: 'Invalid payload' });
      return;
    }

    const existing = await findUserByEmail(parsed.data.email);
    if (existing) {
      res.status(400).json({ detail: 'Email already registered' });
      return;
    }

    const created = await createUser({
      email: parsed.data.email,
      username: parsed.data.email.split('@')[0] ?? null,
      fullName: parsed.data.fullName ?? null,
      passwordHash: 'placeholder',
    });

    res.status(201).json({ access_token: 'token', user: created });
  });

  return app;
}
