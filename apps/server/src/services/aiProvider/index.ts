import {
  deleteAiProvider,
  findAiProvider,
  listAiProvidersByUser,
  upsertAiProvider,
  type AiProviderItem,
  type Database,
} from '@mera/db';
import { decryptSecret, encryptSecret, maskSecret } from '../../common/crypto';
import { isSupportedProvider } from '../../integrations/ai/model';

export interface ProviderCredential {
  apiKey: string;
  baseUrl?: string;
}

/** What the client may see: no ciphertext and no plain key. */
export interface ProviderSummary {
  baseUrl: string | null;
  keyHint: string;
  provider: string;
  updatedAt: Date;
}

const toSummary = (row: AiProviderItem): ProviderSummary => ({
  baseUrl: row.baseUrl,
  keyHint: row.keyHint,
  provider: row.provider,
  updatedAt: row.updatedAt,
});

export interface SaveProviderInput {
  apiKey: string;
  baseUrl?: string;
  provider: string;
}

export async function listProviderSummaries(
  db: Database,
  userId: string,
): Promise<ProviderSummary[]> {
  const rows = await listAiProvidersByUser(db, userId);
  return rows.map(toSummary);
}

export async function saveProviderCredential(
  db: Database,
  userId: string,
  input: SaveProviderInput,
): Promise<ProviderSummary> {
  if (!isSupportedProvider(input.provider)) {
    throw new Error(`Unsupported provider: ${input.provider}`);
  }

  const row = await upsertAiProvider(db, {
    userId,
    provider: input.provider,
    apiKeyEncrypted: encryptSecret(input.apiKey),
    keyHint: maskSecret(input.apiKey),
    baseUrl: input.baseUrl ?? null,
  });

  return toSummary(row);
}

export const removeProviderCredential = (
  db: Database,
  userId: string,
  provider: string,
): Promise<boolean> => deleteAiProvider(db, userId, provider);

/** Plain credential for one provider, or null when the user has not saved one. */
export async function credentialFor(
  db: Database,
  userId: string,
  provider: string,
): Promise<ProviderCredential | null> {
  const row = await findAiProvider(db, userId, provider);
  if (row === null) return null;

  return {
    apiKey: decryptSecret(row.apiKeyEncrypted),
    ...(row.baseUrl === null ? {} : { baseUrl: row.baseUrl }),
  };
}

/** Providers the user has configured, so the composer can offer them. */
export async function credentialProviders(db: Database, userId: string): Promise<string[]> {
  const rows = await listAiProvidersByUser(db, userId);
  return rows.map((row) => row.provider);
}
