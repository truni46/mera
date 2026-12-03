import { existsSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { Algorithm } from 'jsonwebtoken';
import { config } from 'dotenv';

function findRepoRoot(): string {
  let dir = dirname(fileURLToPath(import.meta.url));
  for (let depth = 0; depth < 6; depth += 1) {
    if (existsSync(resolve(dir, '.env'))) return dir;
    const parent = dirname(dir);
    if (parent === dir) break;
    dir = parent;
  }
  return process.cwd();
}

const repoRoot = findRepoRoot();
const appEnv = process.env.APP_ENV ?? 'local';

config({ path: resolve(repoRoot, '.env') });
config({ path: resolve(repoRoot, `.env.${appEnv}`), override: true });
config({ path: resolve(repoRoot, '.env.local'), override: true });

export const env = {
  repoRoot,
  appEnv,
  // The Python service keeps `PORT` (3000). The gateway uses its own var so
  // both can read the same `.env` without fighting over the port.
  port: Number(process.env.BACKEND_PORT ?? 3001),
  host: process.env.BACKEND_HOST ?? '0.0.0.0',
  pythonUrl: process.env.PYTHON_URL ?? 'http://localhost:3000',
  db: {
    host: process.env.DB_HOST ?? 'localhost',
    port: Number(process.env.DB_PORT ?? 5432),
    name: process.env.DB_NAME ?? 'mera',
    user: process.env.DB_USER ?? 'mera',
    password: process.env.DB_PASSWORD ?? '',
  },
  jwt: {
    secret: process.env.JWT_SECRET ?? 'super-secret-key-change-this',
    algorithm: (process.env.JWT_ALGORITHM ?? 'HS256') as Algorithm,
    expiresMinutes: Number(process.env.ACCESS_TOKEN_EXPIRE_MINUTES ?? 1440),
  },
} as const;
