import { z } from 'zod';

export const registerBody = z.object({
  email: z.string().email(),
  password: z.string().min(1),
  username: z.string().optional(),
  fullName: z.string().optional(),
});

/** The login endpoint takes an OAuth2 password form, not JSON. */
export const loginForm = z.object({
  username: z.string().min(1),
  password: z.string().min(1),
});

export interface CurrentUser {
  id: string;
  email: string;
  username: string | null;
  fullName: string | null;
  role: string | null;
  preferences: Record<string, unknown> | null;
}

export interface RegisteredUser {
  id: string;
  email: string;
  username: string | null;
  fullName: string | null;
  role: string | null;
  createdAt: string | null;
}

export interface AuthenticatedUser extends RegisteredUser {
  preferences: Record<string, unknown> | null;
  updatedAt: string | null;
}
