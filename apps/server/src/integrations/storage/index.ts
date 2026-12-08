import { existsSync } from 'node:fs';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { basename, extname, join, resolve } from 'node:path';
import { env } from '../../config/env';
import { logger } from '../../config/logger';
import { isR2Key, r2Storage } from './r2';

/**
 * Both services touch the same files: the gateway deletes and serves them, the
 * Python service reads them for OCR, parsing and indexing. The paths below must
 * stay in step with `UPLOAD_DIR` / `OCR_DIR` in
 * `server/modules/knowledge/service.py`.
 */
export const uploadDir = resolve(env.repoRoot, 'data', 'uploads');
export const ocrDir = resolve(uploadDir, 'ocr');

export function ocrPathFor(documentId: string): string {
  return join(ocrDir, `${documentId}_ocr.txt`);
}

/** Deletes a local file, ignoring a missing one, like the Python service does. */
export async function removeLocalFile(path: string | null | undefined): Promise<void> {
  if (!path) return;
  try {
    if (existsSync(path)) await rm(path, { force: true });
  } catch (error) {
    logger.error({ err: error, path }, 'failed to remove local file');
  }
}

/** Downloads an R2 object into a temp file and returns its path. */
export async function downloadToTemp(key: string): Promise<string> {
  const bytes = await r2Storage.getBytes(key);
  const dir = await mkdtemp(join(tmpdir(), 'r2_'));
  const path = join(dir, basename(key) || `object${extname(key) || '.bin'}`);
  await writeFile(path, bytes);
  logger.info({ key, path }, 'downloaded r2 object to temp');
  return path;
}

export async function readLocalText(path: string, maxChars = 100_000): Promise<string> {
  const content = await readFile(path, 'utf8');
  return content.slice(0, maxChars);
}

export { isR2Key, r2Storage };
