import { describe, expect, it } from 'vitest';
import jwt from 'jsonwebtoken';
import { env } from '../../config/env';
import { createAccessToken, hashPassword, verifyPassword } from './service';

/**
 * Produced by the Python service:
 *   bcrypt.hashpw(b'CrossCheck123!', bcrypt.gensalt())   # bcrypt 5.0.0
 * Existing password hashes in the database were written by that code, so this
 * is the check that decides whether they keep working.
 */
const PYTHON_HASH = '$2b$12$4GD5WKKlIot3Yz1N0m6xJOOQYD6Q/6zCeBMUYdbftMGrBRK3scgnO';
const PYTHON_PASSWORD = 'CrossCheck123!';

describe('password hashing', () => {
  it('verifies a hash written by the Python service', () => {
    expect(verifyPassword(PYTHON_PASSWORD, PYTHON_HASH)).toBe(true);
  });

  it('rejects a wrong password against a Python hash', () => {
    expect(verifyPassword('not-the-password', PYTHON_HASH)).toBe(false);
  });

  it('writes hashes in the same bcrypt family Python writes', () => {
    const hash = hashPassword(PYTHON_PASSWORD);
    expect(hash.startsWith('$2b$')).toBe(true);
    expect(verifyPassword(PYTHON_PASSWORD, hash)).toBe(true);
  });
});

describe('access tokens', () => {
  it('signs a payload with sub and exp, like the Python service', () => {
    const token = createAccessToken('user-123');
    const payload = jwt.verify(token, env.jwt.secret, { algorithms: [env.jwt.algorithm] });

    expect(typeof payload).not.toBe('string');
    if (typeof payload === 'string') return;

    expect(payload.sub).toBe('user-123');
    expect(typeof payload.exp).toBe('number');

    const lifetimeSeconds = (payload.exp ?? 0) - Math.floor(Date.now() / 1000);
    expect(lifetimeSeconds).toBeGreaterThan(env.jwt.expiresMinutes * 60 - 60);
    expect(lifetimeSeconds).toBeLessThanOrEqual(env.jwt.expiresMinutes * 60);
  });

  it('rejects a token signed with a different secret', () => {
    const foreign = jwt.sign({ sub: 'user-123' }, 'some-other-secret', { algorithm: 'HS256' });
    expect(() => jwt.verify(foreign, env.jwt.secret, { algorithms: ['HS256'] })).toThrow();
  });
});
