import bcrypt from 'bcrypt';
import jwt from 'jsonwebtoken';
import type { Algorithm } from 'jsonwebtoken';
import { env } from '../../config/env';
import { ApiError } from '../../common/errors';
import { findIdByEmail, findByEmailWithHash, insertUser } from './repository';
import type { AuthenticatedUser, RegisteredUser } from './types';
import type { UserRow } from './model';

export function hashPassword(password: string): string {
  return bcrypt.hashSync(password, bcrypt.genSaltSync());
}

export function verifyPassword(plainPassword: string, hashedPassword: string): boolean {
  return bcrypt.compareSync(plainPassword, hashedPassword);
}

export function createAccessToken(subject: string): string {
  return jwt.sign({ sub: subject }, env.jwt.secret, {
    algorithm: env.jwt.algorithm as Algorithm,
    expiresIn: env.jwt.expiresMinutes * 60,
  });
}

export async function registerUser(
  email: string,
  password: string,
  username?: string,
  fullName?: string,
): Promise<RegisteredUser> {
  const existing = await findIdByEmail(email);
  if (existing !== null) {
    throw new ApiError(400, 'Email already registered');
  }

  const created = await insertUser({
    email,
    passwordHash: hashPassword(password),
    username: username ?? email.split('@')[0] ?? null,
    fullName: fullName ?? null,
  });

  if (created === null) {
    throw new ApiError(500, 'Registration failed');
  }
  return created;
}

/** Returns the row without its password hash, matching what the Python service sends. */
export async function authenticateUser(
  email: string,
  password: string,
): Promise<AuthenticatedUser | null> {
  const row: UserRow | null = await findByEmailWithHash(email);
  if (row === null) return null;
  if (!verifyPassword(password, row.passwordHash)) return null;

  return {
    id: row.id,
    email: row.email,
    username: row.username,
    fullName: row.fullName,
    role: row.role,
    preferences: (row.preferences as Record<string, unknown> | null) ?? null,
    createdAt: row.createdAt === null ? null : row.createdAt.toISOString(),
    updatedAt: row.updatedAt === null ? null : row.updatedAt.toISOString(),
  };
}
