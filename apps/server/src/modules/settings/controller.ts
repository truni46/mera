import type { Request, Response } from 'express';
import { ApiError } from '../../common/errors';
import { currentUser } from '../../common/deps';
import { settingsBody } from './types';
import { getSettings, updateSettings } from './service';

export async function readSettings(req: Request, res: Response): Promise<void> {
  res.json(await getSettings(currentUser(req).id));
}

export async function writeSettings(req: Request, res: Response): Promise<void> {
  const parsed = settingsBody.safeParse(req.body);
  if (!parsed.success) {
    throw new ApiError(422, 'Settings payload must be an object');
  }

  res.json(await updateSettings(currentUser(req).id, parsed.data));
}
