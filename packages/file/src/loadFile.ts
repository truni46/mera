import { stat } from 'node:fs/promises';
import { basename, extname } from 'node:path';
import { getFileLoader } from './loaders';
import { getFileType } from './utils';
import type { FileDocument, FileMetadata } from './types';

export class UnsupportedFileTypeError extends Error {
  fileType: string;

  constructor(fileType: string, filename: string) {
    super(`Unsupported file type '${fileType || 'unknown'}' for file '${filename}'.`);
    this.name = 'UnsupportedFileTypeError';
    this.fileType = fileType;
  }
}

/**
 * Loads a file and returns its aggregated content plus the pages it was built
 * from. The parser is chosen from the extension; `fileMetadata` can override
 * the filename, type and timestamps read from the filesystem.
 */
export async function loadFile(filePath: string, fileMetadata?: FileMetadata): Promise<FileDocument> {
  const extension = extname(filePath).slice(1).toLowerCase();
  const source = fileMetadata?.source ?? filePath;
  const filename = fileMetadata?.filename ?? basename(filePath);
  const fileType = fileMetadata?.fileType ?? extension;

  const stats = await stat(filePath).catch(() => undefined);
  const createdTime = fileMetadata?.createdTime ?? stats?.birthtime ?? new Date();
  const modifiedTime = fileMetadata?.modifiedTime ?? stats?.mtime ?? new Date();

  const parserType = getFileType(filePath);
  if (parserType === undefined) {
    throw new UnsupportedFileTypeError(fileType, filename);
  }

  const LoaderClass = await getFileLoader(parserType);
  const loader = new LoaderClass();
  const pages = await loader.loadPages(filePath);
  const content = await loader.aggregateContent(pages);

  return {
    content,
    createdTime,
    fileType,
    filename,
    metadata: {},
    modifiedTime,
    pages,
    source,
    totalCharCount: pages.reduce((sum, page) => sum + page.charCount, 0),
    totalLineCount: pages.reduce((sum, page) => sum + page.lineCount, 0),
  };
}
