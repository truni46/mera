import { eq } from 'drizzle-orm';
import { db } from '../../db/client';
import { users, type NewUserRow, type UserRow } from '../../db/schema';

export async function findUserByEmail(email: string): Promise<UserRow | null> {
  const rows = await db.select().from(users).where(eq(users.email, email)).limit(1);
  return rows[0] ?? null;
}

export async function createUser(input: NewUserRow): Promise<UserRow | null> {
  const rows = await db.insert(users).values(input).returning();
  return rows[0] ?? null;
}
