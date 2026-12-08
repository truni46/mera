import { readFile } from 'node:fs/promises';
import type { DocumentPage, FileLoaderInterface } from '../types';
import { createErrorPage } from '../utils';

/**
 * Heuristic for UTF-16 without a BOM: null bytes cluster on the high byte of
 * each code unit, so their parity tells LE from BE.
 */
function detectUtf16NoBom(buffer: Buffer): 'utf-16le' | 'utf-16be' | null {
  const sample = buffer.subarray(0, 1024);
  if (sample.length < 4) return null;

  let evenZeros = 0;
  let oddZeros = 0;
  for (let index = 0; index < sample.length; index += 1) {
    if (sample[index] !== 0) continue;
    if (index % 2 === 0) evenZeros += 1;
    else oddZeros += 1;
  }

  const zeros = evenZeros + oddZeros;
  if (zeros / sample.length < 0.3) return null;
  if (oddZeros > evenZeros * 4) return 'utf-16le';
  if (evenZeros > oddZeros * 4) return 'utf-16be';
  return null;
}

/** Reads a text file, detecting UTF-8/UTF-16 via BOM and falling back to UTF-8. */
async function readTextFile(filePath: string): Promise<string> {
  const buffer = await readFile(filePath);

  if (buffer.length >= 2 && buffer[0] === 0xff && buffer[1] === 0xfe) {
    return new TextDecoder('utf-16le').decode(buffer.subarray(2));
  }
  if (buffer.length >= 2 && buffer[0] === 0xfe && buffer[1] === 0xff) {
    return new TextDecoder('utf-16be').decode(buffer.subarray(2));
  }
  if (buffer.length >= 3 && buffer[0] === 0xef && buffer[1] === 0xbb && buffer[2] === 0xbf) {
    return buffer.subarray(3).toString('utf8');
  }

  const variant = detectUtf16NoBom(buffer);
  if (variant !== null) return new TextDecoder(variant).decode(buffer);
  return buffer.toString('utf8');
}

/** Loader for plain text and text-readable formats; the whole file is one page. */
export class TextLoader implements FileLoaderInterface {
  async loadPages(filePath: string): Promise<DocumentPage[]> {
    try {
      const content = await readTextFile(filePath);
      const lineCount = content.split('\n').length;
      return [
        {
          charCount: content.length,
          lineCount,
          metadata: { lineNumberEnd: lineCount, lineNumberStart: 1 },
          pageContent: content,
        },
      ];
    } catch (error) {
      return [createErrorPage('text file', error)];
    }
  }

  async aggregateContent(pages: DocumentPage[]): Promise<string> {
    return pages.map((page) => page.pageContent).join('\n');
  }
}
