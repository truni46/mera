import { generateKeyPairSync, randomUUID } from 'node:crypto';

// Generates an RS256 JWKS for JWKS_KEY (internal async-router JWT). Mirrors
// LobeHub's scripts/generate-oidc-jwk.mjs; no dependency needed.
const { privateKey } = generateKeyPairSync('rsa', { modulusLength: 2048 });
const privateJwk = privateKey.export({ format: 'jwk' });

const jwks = {
  keys: [{ ...privateJwk, alg: 'RS256', use: 'sig', kid: randomUUID() }],
};

console.log(`JWKS_KEY=${JSON.stringify(jwks)}`);
