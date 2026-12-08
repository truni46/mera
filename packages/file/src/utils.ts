import { extname } from 'node:path';
import type { DocumentPage, SupportedFileType } from './types';

/** Extensions read directly as UTF-8 text (markup, config, data, source code). */
export const TEXT_READABLE_FILE_TYPES = [
  'txt',
  'md',
  'markdown',
  'mdx',
  'json',
  'jsonc',
  'json5',
  'xml',
  'yaml',
  'yml',
  'toml',
  'ini',
  'cfg',
  'conf',
  'csv',
  'env',
  'properties',
  'html',
  'htm',
  'css',
  'scss',
  'less',
  'js',
  'jsx',
  'ts',
  'tsx',
  'mjs',
  'cjs',
  'mts',
  'cts',
  'vue',
  'svelte',
  'svg',
  'php',
  'py',
  'rb',
  'java',
  'c',
  'cpp',
  'h',
  'hpp',
  'cs',
  'go',
  'rs',
  'swift',
  'kt',
  'sh',
  'bash',
  'bat',
  'ps1',
  'lua',
  'dart',
  'scala',
  'groovy',
  'gradle',
  'tex',
  'sty',
  'cls',
  'bib',
  'log',
  'sql',
  'patch',
  'diff',
];

export function isTextReadableFile(fileType: string): boolean {
  return TEXT_READABLE_FILE_TYPES.includes(fileType.toLowerCase());
}

/**
 * Picks the parser for a path from its extension. Text-readable extensions and
 * extensionless files map to `txt`; anything without a parser returns undefined.
 */
export function getFileType(filePath: string): SupportedFileType | undefined {
  const extension = extname(filePath).toLowerCase().replace('.', '');
  if (extension === '') return 'txt';
  if (isTextReadableFile(extension)) return 'txt';

  switch (extension) {
    case 'pdf': {
      return 'pdf';
    }
    case 'docx': {
      return 'docx';
    }
    case 'xls':
    case 'xlsx': {
      return 'excel';
    }
    case 'pptx': {
      return 'pptx';
    }
    default: {
      return undefined;
    }
  }
}

/** A zero-length page carrying an error, so a bad file never throws from a loader. */
export function createErrorPage(label: string, error: unknown): DocumentPage {
  const message = error instanceof Error ? error.message : String(error);
  return {
    charCount: 0,
    lineCount: 0,
    metadata: { error: `Failed to load ${label}: ${message}` },
    pageContent: '',
  };
}
