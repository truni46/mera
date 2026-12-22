import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('@mera/db', () => ({
  listSystemSettings: vi.fn(),
  upsertSystemSetting: vi.fn(),
  deleteSystemSettings: vi.fn(),
}));

import { env } from '@mera/config';
import {
  deleteSystemSettings,
  listSystemSettings,
  upsertSystemSetting,
  type Database,
  type SystemSettingRow,
} from '@mera/db';
import {
  listAdminSettings,
  loadAdminSettings,
  resetAdminSettings,
  updateAdminSettings,
} from '../settings';
import { isAdminUser } from '../access';

const db = {} as Database;
let store: Map<string, SystemSettingRow>;

beforeEach(() => {
  vi.resetAllMocks();
  store = new Map();
  vi.mocked(listSystemSettings).mockImplementation(async () =>
    [...store.values()].sort((a, b) => a.key.localeCompare(b.key)),
  );
  vi.mocked(upsertSystemSetting).mockImplementation(async (_db, values) => {
    const existing = store.get(values.key);
    const now = new Date();
    const row: SystemSettingRow = {
      key: values.key,
      value: values.value,
      secret: values.secret ?? false,
      updatedBy: values.updatedBy ?? null,
      createdAt: existing?.createdAt ?? now,
      updatedAt: now,
    };
    store.set(row.key, row);
    return row;
  });
  vi.mocked(deleteSystemSettings).mockImplementation(async (_db, keys) => {
    let removed = 0;
    for (const key of keys) {
      if (store.delete(key)) removed += 1;
    }
    return removed;
  });
});

describe('isAdminUser', () => {
  it('accepts the admin role and ADMIN_EMAILS entries', () => {
    const mutable = env as unknown as { admin: { emails: string[] } };
    const original = [...mutable.admin.emails];
    try {
      mutable.admin.emails.push('boss@mera.app');
      expect(isAdminUser({ email: 'any@mera.app', role: 'admin' })).toBe(true);
      expect(isAdminUser({ email: 'BOSS@mera.app', role: null })).toBe(true);
      expect(isAdminUser({ email: 'user@mera.app', role: 'user' })).toBe(false);
      expect(isAdminUser(null)).toBe(false);
    } finally {
      mutable.admin.emails = original;
    }
  });
});

describe('admin settings service', () => {
  it('loads env defaults and applies database overrides', async () => {
    const originalProvider = env.llm.provider;
    const originalModel = env.llm.model;
    await loadAdminSettings(db);
    const initial = listAdminSettings();
    expect(initial.settings.find((entry) => entry.key === 'LLM_PROVIDER')).toMatchObject({
      source: 'env',
      value: originalProvider,
    });
    expect(initial.groups.length).toBeGreaterThan(0);

    const result = await updateAdminSettings(db, 'admin-1', {
      LLM_PROVIDER: 'openai',
      LLM_MODEL: 'gpt-test',
      EMBEDDING_DIM: 2048,
    });

    expect(env.llm.provider).toBe('openai');
    expect(env.llm.model).toBe('gpt-test');
    expect(env.embedding.dim).toBe(2048);
    expect(result.settings.find((entry) => entry.key === 'LLM_PROVIDER')).toMatchObject({
      source: 'database',
      value: 'openai',
      updatedBy: 'admin-1',
    });

    await resetAdminSettings(db, ['LLM_PROVIDER', 'LLM_MODEL', 'EMBEDDING_DIM']);
    expect(env.llm.provider).toBe(originalProvider);
    expect(env.llm.model).toBe(originalModel);
    expect(listAdminSettings().settings.find((entry) => entry.key === 'LLM_PROVIDER')?.source).toBe(
      'env',
    );
  });

  it('encrypts secrets at rest and never returns their value', async () => {
    const originalSecret = env.connectors.oauth.google.clientSecret;
    await loadAdminSettings(db);

    const result = await updateAdminSettings(db, 'admin-1', {
      GOOGLE_OAUTH_CLIENT_SECRET: 'super-secret',
    });

    const stored = store.get('GOOGLE_OAUTH_CLIENT_SECRET');
    expect(stored?.secret).toBe(true);
    expect(stored?.value).not.toContain('super-secret');
    expect(env.connectors.oauth.google.clientSecret).toBe('super-secret');
    const view = result.settings.find((entry) => entry.key === 'GOOGLE_OAUTH_CLIENT_SECRET');
    expect(view).toMatchObject({ secret: true, value: null, hasValue: true, maskedValue: '••••••••' });
    expect(JSON.stringify(result)).not.toContain('super-secret');

    await resetAdminSettings(db, ['GOOGLE_OAUTH_CLIENT_SECRET']);
    expect(env.connectors.oauth.google.clientSecret).toBe(originalSecret);
  });

  it('validates keys and values', async () => {
    await loadAdminSettings(db);
    await expect(updateAdminSettings(db, 'admin-1', { NOPE: 'x' })).rejects.toMatchObject({
      status: 422,
    });
    await expect(
      updateAdminSettings(db, 'admin-1', { EMBEDDING_DIM: 0 }),
    ).rejects.toMatchObject({ status: 422 });
    await expect(
      updateAdminSettings(db, 'admin-1', { OLLAMA_BASE_URL: 'not-a-url' }),
    ).rejects.toMatchObject({ status: 422 });
    expect(upsertSystemSetting).not.toHaveBeenCalled();
  });

  it('reports restart-required keys when they change', async () => {
    await loadAdminSettings(db);
    const result = await updateAdminSettings(db, 'admin-1', {
      MCP_TOOL_TIMEOUT_MS: 30_000,
    });
    expect(result.restartRequired).toEqual(['MCP_TOOL_TIMEOUT_MS']);

    const reset = await resetAdminSettings(db, ['MCP_TOOL_TIMEOUT_MS']);
    expect(reset.restartRequired).toEqual(['MCP_TOOL_TIMEOUT_MS']);
  });

  it('ignores malformed stored overrides and falls back to env', async () => {
    store.set('EMBEDDING_DIM', {
      key: 'EMBEDDING_DIM',
      value: '"not-a-number"',
      secret: false,
      updatedBy: null,
      createdAt: new Date(),
      updatedAt: new Date(),
    });
    await loadAdminSettings(db);
    const view = listAdminSettings().settings.find((entry) => entry.key === 'EMBEDDING_DIM');
    expect(view?.source).toBe('env');
  });
});
