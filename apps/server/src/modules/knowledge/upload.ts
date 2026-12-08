import { env } from '@mera/config';
import multer from 'multer';

/**
 * In-memory multipart handler for `POST /documents/upload`. The pipeline reads
 * `file.buffer` directly, so nothing is written to disk before parse.
 */
export const uploadMiddleware = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: env.uploads.maxFileSize, files: env.uploads.maxFiles },
}).array('files');
