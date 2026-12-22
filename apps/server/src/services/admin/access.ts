import { env } from '@mera/config';

/** Admin access is a database role or an email listed in ADMIN_EMAILS. */
export function isAdminUser(
  user: { email: string; role?: string | null } | null | undefined,
): boolean {
  if (user === null || user === undefined) return false;
  if (user.role?.toLowerCase() === 'admin') return true;
  return env.admin.emails.includes(user.email.toLowerCase());
}
