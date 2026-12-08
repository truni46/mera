import { beforeEach, describe, expect, it, vi } from 'vitest';
import request from 'supertest';

vi.mock('./repository', () => ({
  findPreferences: vi.fn(),
  savePreferences: vi.fn(),
}));

vi.mock('../auth/repository', () => ({
  findIdByEmail: vi.fn(),
  findByEmailWithHash: vi.fn(),
  findById: vi.fn(),
  insertUser: vi.fn(),
}));

import { buildApp } from '../../app';
import * as authRepository from '../auth/repository';
import * as repository from './repository';
import { createAccessToken } from '../auth/service';
import { DEFAULT_SETTINGS } from './types';

const app = buildApp({ checkDb: async () => true });
const mockedSettings = vi.mocked(repository);
const mockedAuth = vi.mocked(authRepository);

const AUTH_HEADER = `Bearer ${createAccessToken('user-1')}`;

beforeEach(() => {
  vi.resetAllMocks();
  mockedAuth.findById.mockResolvedValue({
    id: 'user-1',
    email: 'demo@mera.app',
    username: 'demo',
    fullName: 'Demo User',
    role: 'user',
    preferences: null,
  });
});

describe('GET /api/v1/settings', () => {
  it('requires authentication', async () => {
    const res = await request(app).get('/api/v1/settings');
    expect(res.status).toBe(401);
  });

  it('returns the defaults when the user has no preferences yet', async () => {
    mockedSettings.findPreferences.mockResolvedValue(null);

    const res = await request(app).get('/api/v1/settings').set('Authorization', AUTH_HEADER);

    expect(res.status).toBe(200);
    expect(res.body).toEqual(DEFAULT_SETTINGS);
  });

  it('merges stored preferences over the defaults', async () => {
    mockedSettings.findPreferences.mockResolvedValue({ theme: 'dark', show_timestamps: false });

    const res = await request(app).get('/api/v1/settings').set('Authorization', AUTH_HEADER);

    expect(res.body).toEqual({ ...DEFAULT_SETTINGS, theme: 'dark', show_timestamps: false });
  });
});

describe('PUT /api/v1/settings', () => {
  it('merges the update, persists it and echoes the result', async () => {
    mockedSettings.findPreferences.mockResolvedValue({ theme: 'dark' });
    mockedSettings.savePreferences.mockResolvedValue(undefined);

    const res = await request(app)
      .put('/api/v1/settings')
      .set('Authorization', AUTH_HEADER)
      .send({ theme: 'light-green', welcome_message: 'hi' });

    expect(res.status).toBe(200);
    expect(res.body).toEqual({ ...DEFAULT_SETTINGS, theme: 'light-green', welcome_message: 'hi' });
    expect(mockedSettings.savePreferences).toHaveBeenCalledWith('user-1', res.body);
  });

  it('rejects a non-object payload with 422', async () => {
    const res = await request(app)
      .put('/api/v1/settings')
      .set('Authorization', AUTH_HEADER)
      .send([1, 2, 3]);

    expect(res.status).toBe(422);
  });
});
