import {
  DeleteObjectCommand,
  GetObjectCommand,
  HeadObjectCommand,
  PutObjectCommand,
  S3Client,
} from '@aws-sdk/client-s3';
import { env } from '../../config/env';
import { logger } from '../../config/logger';

/**
 * Mirrors `isR2Key` in `server/modules/storage/r2Storage.py`: a stored
 * `filePath` is either an R2 object key or a local filesystem path.
 */
export function isR2Key(storageRef: string | null | undefined): boolean {
  if (!storageRef) return false;
  return storageRef.startsWith('documents/') || storageRef.startsWith('ocr/');
}

function resolveEndpoint(): string {
  if (env.r2.endpoint) return env.r2.endpoint;
  if (env.r2.accountId) return `https://${env.r2.accountId}.r2.cloudflarestorage.com`;
  return '';
}

let client: S3Client | null = null;

function getClient(): S3Client {
  client ??= new S3Client({
    endpoint: resolveEndpoint(),
    region: env.r2.region,
    credentials: {
      accessKeyId: env.r2.accessKeyId,
      secretAccessKey: env.r2.secretAccessKey,
    },
  });
  return client;
}

async function getObjectBytes(key: string): Promise<Buffer> {
  const response = await getClient().send(
    new GetObjectCommand({ Bucket: env.r2.bucket, Key: key }),
  );
  const body = response.Body;
  if (body === undefined) return Buffer.alloc(0);
  const bytes = await body.transformToByteArray();
  return Buffer.from(bytes);
}

export const r2Storage = {
  get enabled(): boolean {
    return env.r2.enabled;
  },

  async uploadBytes(content: Buffer, key: string, contentType: string): Promise<string> {
    await getClient().send(
      new PutObjectCommand({
        Bucket: env.r2.bucket,
        Key: key,
        Body: content,
        ContentType: contentType,
      }),
    );
    logger.info({ key, bytes: content.length }, 'r2 uploadBytes');
    return key;
  },

  getBytes: getObjectBytes,

  async readText(key: string, maxChars = 100_000): Promise<string> {
    try {
      const bytes = await getObjectBytes(key);
      return bytes.toString('utf8').slice(0, maxChars);
    } catch (error) {
      logger.error({ err: error, key }, 'r2 readText failed');
      return '';
    }
  },

  async deleteObject(key: string): Promise<void> {
    await getClient().send(new DeleteObjectCommand({ Bucket: env.r2.bucket, Key: key }));
    logger.info({ key }, 'r2 delete');
  },

  async exists(key: string): Promise<boolean> {
    try {
      await getClient().send(new HeadObjectCommand({ Bucket: env.r2.bucket, Key: key }));
      return true;
    } catch (error) {
      logger.warn({ err: error, key }, 'r2 exists returned false');
      return false;
    }
  },
};
