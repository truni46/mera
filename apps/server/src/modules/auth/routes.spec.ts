import { beforeEach, describe, expect, it, vi } from 'vitest';
import request from 'supertest';

vi.mock('./repository', () => ({
  findIdByEmail: vi.fn(),
  findByEmailWithHash: vi.fn(),
  findById: vi.fn(),
  insertUser: vi.fn(),
}));

import { buildApp } from '../../app';
import * as repository from './repository';
import { createAccessToken, hashPassword } from './service';

const app = buildApp({ checkDb: async () => true });
const mocked = vi.mocked(repository);

const CURRENT_USER = {
  id: 'user-1',
  email: 'demo@mera.app',
  username: 'demo',
  fullName: 'Demo User',
  role: 'user',
  preferences: null,
};

beforeEach(() => {
  vi.resetAllMocks();
});

describe('POST /api/v1/auth/register', () => {
  it('creates the user, hashes the password and returns a token', async () => {
    mocked.findIdByEmail.mockResolvedValue(null);
    mocked.insertUser.mockResolvedValue({
      id: 'user-1',
      email: 'demo@mera.app',
      username: 'demo',
      fullName: 'Demo User',
      role: 'user',
      createdAt: '2026-12-03T00:00:00.000Z',
    });

    const res = await request(app)
      .post('/api/v1/auth/register')
      .send({ email: 'demo@mera.app', password: 'CrossCheck123!', fullName: 'Demo User' });

    expect(res.status).toBe(200);
    expect(res.body.token_type).toBe('bearer');
    expect(typeof res.body.access_token).toBe('string');
    expect(res.body.user.id).toBe('user-1');

    const inserted = mocked.insertUser.mock.calls[0]?.[0];
    expect(inserted?.passwordHash.startsWith('$2b$')).toBe(true);
    expect(inserted?.passwordHash).not.toBe('CrossCheck123!');
    // Python defaults the username to the local part of the email.
    expect(inserted?.username).toBe('demo');
  });

  it('rejects a duplicate email with 400', async () => {
    mocked.findIdByEmail.mockResolvedValue('user-1');

    const res = await request(app)
      .post('/api/v1/auth/register')
      .send({ email: 'demo@mera.app', password: 'CrossCheck123!' });

    expect(res.status).toBe(400);
    expect(res.body).toEqual({ detail: 'Email already registered' });
  });

  it('rejects an invalid email with 422', async () => {
    const res = await request(app).post('/api/v1/auth/register').send({ email: 'nope' });

    expect(res.status).toBe(422);
    expect(typeof res.body.detail).toBe('string');
  });
});

describe('POST /api/v1/auth/login', () => {
  it('accepts an OAuth2 password form and returns a token', async () => {
    mocked.findByEmailWithHash.mockResolvedValue({
      ...CURRENT_USER,
      passwordHash: hashPassword('CrossCheck123!'),
      createdAt: new Date('2026-12-03T00:00:00.000Z'),
      updatedAt: new Date('2026-12-03T00:00:00.000Z'),
    });

    const res = await request(app)
      .post('/api/v1/auth/login')
      .type('form')
      .send({ username: 'demo@mera.app', password: 'CrossCheck123!' });

    expect(res.status).toBe(200);
    expect(res.body.token_type).toBe('bearer');
    expect(res.body.user.email).toBe('demo@mera.app');
    // The hash must never reach the client.
    expect(JSON.stringify(res.body)).not.toContain('passwordHash');
  });

  it('rejects a wrong password with 401', async () => {
    mocked.findByEmailWithHash.mockResolvedValue({
      ...CURRENT_USER,
      passwordHash: hashPassword('CrossCheck123!'),
      createdAt: new Date(),
      updatedAt: new Date(),
    });

    const res = await request(app)
      .post('/api/v1/auth/login')
      .type('form')
      .send({ username: 'demo@mera.app', password: 'wrong' });

    expect(res.status).toBe(401);
    expect(res.body).toEqual({ detail: 'Incorrect email or password' });
  });

  it('rejects an unknown email with 401', async () => {
    mocked.findByEmailWithHash.mockResolvedValue(null);

    const res = await request(app)
      .post('/api/v1/auth/login')
      .type('form')
      .send({ username: 'nobody@mera.app', password: 'CrossCheck123!' });

    expect(res.status).toBe(401);
  });
});

describe('GET /api/v1/auth/me', () => {
  it('rejects a missing token with 401 and a Bearer challenge', async () => {
    const res = await request(app).get('/api/v1/auth/me');

    expect(res.status).toBe(401);
    expect(res.body).toEqual({ detail: 'Could not validate credentials' });
    expect(res.headers['www-authenticate']).toBe('Bearer');
  });

  it('rejects a malformed token with 401', async () => {
    const res = await request(app).get('/api/v1/auth/me').set('Authorization', 'Bearer not-a-jwt');

    expect(res.status).toBe(401);
  });

  it('returns the current user for a valid token', async () => {
    mocked.findById.mockResolvedValue(CURRENT_USER);

    const res = await request(app)
      .get('/api/v1/auth/me')
      .set('Authorization', `Bearer ${createAccessToken('user-1')}`);

    expect(res.status).toBe(200);
    expect(res.body).toEqual(CURRENT_USER);
    expect(mocked.findById).toHaveBeenCalledWith('user-1');
  });

  it('rejects a valid token whose user no longer exists', async () => {
    mocked.findById.mockResolvedValue(null);

    const res = await request(app)
      .get('/api/v1/auth/me')
      .set('Authorization', `Bearer ${createAccessToken('deleted-user')}`);

    expect(res.status).toBe(401);
  });
});
