import { createCipheriv, createDecipheriv, createHash, randomBytes } from 'node:crypto';
import { env, logger } from '@mera/config';

const ALGORITHM = 'aes-256-gcm';
const IV_LENGTH = 12;

function encryptionKey(): Buffer {
  const secret = env.security.byokSecret;
  if (secret === '') {
    logger.error('BYOK_SECRET (or AUTH_SECRET / JWKS_KEY) is required to store provider keys');
    throw new Error('Missing encryption secret for provider credentials');
  }

  return createHash('sha256').update(secret).digest();
}

/** AES-256-GCM, serialized as `iv.tag.ciphertext` (base64). */
export function encryptSecret(plain: string): string {
  const iv = randomBytes(IV_LENGTH);
  const cipher = createCipheriv(ALGORITHM, encryptionKey(), iv);
  const encrypted = Buffer.concat([cipher.update(plain, 'utf8'), cipher.final()]);

  return [
    iv.toString('base64'),
    cipher.getAuthTag().toString('base64'),
    encrypted.toString('base64'),
  ].join('.');
}

export function decryptSecret(payload: string): string {
  const [ivPart, tagPart, dataPart] = payload.split('.');
  if (!ivPart || !tagPart || !dataPart) throw new Error('Malformed encrypted secret');

  const decipher = createDecipheriv(ALGORITHM, encryptionKey(), Buffer.from(ivPart, 'base64'));
  decipher.setAuthTag(Buffer.from(tagPart, 'base64'));

  return Buffer.concat([
    decipher.update(Buffer.from(dataPart, 'base64')),
    decipher.final(),
  ]).toString('utf8');
}

/** Shown back to the owner so they can tell which key a row holds. */
export const maskSecret = (value: string): string =>
  value.length <= 4 ? '••••' : `••••${value.slice(-4)}`;
