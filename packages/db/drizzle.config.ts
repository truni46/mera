import { existsSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { config as loadEnv } from 'dotenv';
import { expand } from 'dotenv-expand';
import { defineConfig } from 'drizzle-kit';

// drizzle-kit evaluates this file outside the app, so the workspace `.env` has to
// be loaded here the same way `@mera/config` loads it (base → env → local).
const findRepoRoot = (): string => {
  let dir = dirname(fileURLToPath(import.meta.url));
  for (let depth = 0; depth < 8; depth += 1) {
    if (existsSync(resolve(dir, '.env'))) return dir;
    const parent = dirname(dir);
    if (parent === dir) break;
    dir = parent;
  }
  return process.cwd();
};

const repoRoot = findRepoRoot();
const appEnv = process.env.APP_ENV ?? 'local';
const parsed: Record<string, string> = {};

const loadFile = (path: string, override: boolean): void => {
  const result = loadEnv({ path, override });
  if (result.parsed) Object.assign(parsed, result.parsed);
};

loadFile(resolve(repoRoot, '.env'), false);
loadFile(resolve(repoRoot, `.env.${appEnv}`), true);
loadFile(resolve(repoRoot, '.env.local'), true);

// Expand `${VAR}` / `$VAR` references, but only for values dotenv actually applied.
expand({
  parsed: Object.fromEntries(
    Object.entries(parsed).filter(([key, value]) => process.env[key] === value),
  ),
});

// `@mera/config` builds the connection from the DB_* parts, so the migration URL
// does too; DATABASE_URL still wins when one is set (CI, managed databases).
const host = process.env.DB_HOST ?? 'localhost';
const port = process.env.DB_PORT ?? '5432';
const name = process.env.DB_NAME ?? 'mera';
const user = process.env.DB_USER ?? 'mera';
const password = process.env.DB_PASSWORD ?? '';

const url =
  process.env.DATABASE_URL ??
  `postgresql://${user}:${encodeURIComponent(password)}@${host}:${port}/${name}`;

export default defineConfig({
  schema: './src/schemas/index.ts',
  out: './drizzle',
  dialect: 'postgresql',
  dbCredentials: { url },
});
