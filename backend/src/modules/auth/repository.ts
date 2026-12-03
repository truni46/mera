import { eq } from 'drizzle-orm';
import { db } from '../../db/client';
import { users } from './model';
import type { CurrentUser, RegisteredUser } from './types';
import type { NewUserRow, UserRow } from './model';

function toIso(value: Date | null): string | null {
  return value === null ? null : value.toISOString();
}

const registeredColumns = {
  id: users.id,
  email: users.email,
  username: users.username,
  fullName: users.fullName,
  role: users.role,
  createdAt: users.createdAt,
};

const currentUserColumns = {
  id: users.id,
  email: users.email,
  username: users.username,
  fullName: users.fullName,
  role: users.role,
  preferences: users.preferences,
};

export async function findIdByEmail(email: string): Promise<string | null> {
  const rows = await db.select({ id: users.id }).from(users).where(eq(users.email, email)).limit(1);
  return rows[0]?.id ?? null;
}

/** Includes the password hash; the service strips it before it reaches the wire. */
export async function findByEmailWithHash(email: string): Promise<UserRow | null> {
  const rows = await db.select().from(users).where(eq(users.email, email)).limit(1);
  return rows[0] ?? null;
}

export async function findById(id: string): Promise<CurrentUser | null> {
  const rows = await db.select(currentUserColumns).from(users).where(eq(users.id, id)).limit(1);
  const row = rows[0];
  if (row === undefined) return null;
  return {
    id: row.id,
    email: row.email,
    username: row.username,
    fullName: row.fullName,
    role: row.role,
    preferences: (row.preferences as Record<string, unknown> | null) ?? null,
  };
}

export async function insertUser(input: NewUserRow): Promise<RegisteredUser | null> {
  const rows = await db.insert(users).values(input).returning(registeredColumns);
  const row = rows[0];
  if (row === undefined) return null;
  return { ...row, createdAt: toIso(row.createdAt) };
}
