import { randomUUID } from 'node:crypto';
import { env } from '@mera/config';
import { SignJWT, importJWK, jwtVerify, type JWK } from 'jose';

/** Claim identifying a token minted by this server for the internal async router. */
const PURPOSE = 'mera-internal-call';

type RsaJwk = JWK & { kid?: string };

/** RS256 RSA keys from the JWKS string. Throws when the key is missing or malformed. */
function parseJwks(jwksString: string | undefined): RsaJwk[] {
  if (!jwksString) {
    throw new Error('JWKS_KEY is not set; generate one with `pnpm --filter @mera/server gen:jwk`');
  }

  const jwks = JSON.parse(jwksString) as { keys?: JWK[] };
  const rsaKeys = (jwks.keys ?? []).filter(
    (key): key is RsaJwk =>
      key.kty === 'RSA' && typeof key.n === 'string' && typeof key.e === 'string',
  );

  if (rsaKeys.length === 0) {
    throw new Error('No RS256 RSA key found in JWKS_KEY');
  }
  return rsaKeys;
}

/** Strips the private parameters, keeping only what verification needs. */
function toPublicKey(key: RsaJwk): JWK {
  return {
    alg: 'RS256',
    kty: 'RSA',
    n: key.n,
    e: key.e,
    ...(key.kid ? { kid: key.kid } : {}),
  };
}

/**
 * Signs a short-lived RS256 JWT proving the request came from the server itself.
 * The key (`JWKS_KEY`) and expiry (`INTERNAL_JWT_EXPIRATION`) are separate from the
 * session secret, mirroring LobeHub's internal JWT.
 */
export async function signInternalJwt(
  jwksString: string | undefined = env.auth.jwksKey,
  expiresIn: string = env.auth.internalJwtExpiration,
): Promise<string> {
  const key = parseJwks(jwksString)[0]!;
  const privateKey = await importJWK(key, 'RS256');

  return new SignJWT({ purpose: PURPOSE })
    .setProtectedHeader({ alg: 'RS256', kid: key.kid ?? 'mera-internal' })
    .setIssuedAt()
    .setJti(randomUUID())
    .setExpirationTime(expiresIn)
    .sign(privateKey);
}

/** Verifies an internal JWT against `JWKS_KEY`. Returns false on any failure. */
export async function verifyInternalJwt(
  token: string,
  jwksString: string | undefined = env.auth.jwksKey,
): Promise<boolean> {
  try {
    const publicKey = await importJWK(toPublicKey(parseJwks(jwksString)[0]!), 'RS256');
    const { payload } = await jwtVerify(token, publicKey, { algorithms: ['RS256'] });
    return payload.purpose === PURPOSE;
  } catch {
    return false;
  }
}
