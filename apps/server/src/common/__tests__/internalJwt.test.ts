import { generateKeyPairSync, randomUUID } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { signInternalJwt, verifyInternalJwt } from '../internalJwt';

/** A fresh RS256 JWKS in the shape `JWKS_KEY` expects. */
function makeJwks(): string {
  const { privateKey } = generateKeyPairSync('rsa', { modulusLength: 2048 });
  const jwk = privateKey.export({ format: 'jwk' });
  return JSON.stringify({ keys: [{ ...jwk, alg: 'RS256', use: 'sig', kid: randomUUID() }] });
}

describe('internal JWT', () => {
  it('signs a token that verifies against the same key', async () => {
    const jwks = makeJwks();
    const token = await signInternalJwt(jwks, '30s');

    expect(await verifyInternalJwt(token, jwks)).toBe(true);
  });

  it('rejects a token signed with a different key', async () => {
    const token = await signInternalJwt(makeJwks(), '30s');

    expect(await verifyInternalJwt(token, makeJwks())).toBe(false);
  });

  it('rejects a malformed token', async () => {
    expect(await verifyInternalJwt('not-a-jwt', makeJwks())).toBe(false);
  });

  it('throws when the key is missing', async () => {
    await expect(signInternalJwt('', '30s')).rejects.toThrow(/JWKS_KEY/);
    expect(await verifyInternalJwt('token', '')).toBe(false);
  });
});
