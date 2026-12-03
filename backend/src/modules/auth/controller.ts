import type { Request, Response } from 'express';
import type { Token } from '@shared/types/auth';
import { ApiError } from '../../common/errors';
import { currentUser } from '../../common/deps';
import { loginForm, registerBody } from './types';
import { authenticateUser, createAccessToken, registerUser } from './service';

export async function register(req: Request, res: Response): Promise<void> {
  const parsed = registerBody.safeParse(req.body);
  if (!parsed.success) {
    throw new ApiError(422, parsed.error.issues[0]?.message ?? 'Invalid payload');
  }

  const user = await registerUser(
    parsed.data.email,
    parsed.data.password,
    parsed.data.username,
    parsed.data.fullName,
  );

  const body: Token = {
    access_token: createAccessToken(user.id),
    token_type: 'bearer',
    user,
  };
  res.json(body);
}

export async function login(req: Request, res: Response): Promise<void> {
  const parsed = loginForm.safeParse(req.body);
  if (!parsed.success) {
    throw new ApiError(401, 'Incorrect email or password');
  }

  const user = await authenticateUser(parsed.data.username, parsed.data.password);
  if (user === null) {
    throw new ApiError(401, 'Incorrect email or password');
  }

  const body: Token = {
    access_token: createAccessToken(user.id),
    token_type: 'bearer',
    user,
  };
  res.json(body);
}

export function me(req: Request, res: Response): void {
  res.json(currentUser(req));
}
