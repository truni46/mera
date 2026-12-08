import { defineConfig } from 'drizzle-kit';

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
