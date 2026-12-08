import { readFile } from 'node:fs/promises';
import type { DocumentPage, FileLoaderInterface } from '../types';
import { createErrorPage } from '../utils';
import { installDomMatrixPolyfill } from './pdfDomMatrix';

type PdfjsModule = typeof import('pdfjs-dist/legacy/build/pdf.mjs');

let pdfjsPromise: Promise<PdfjsModule> | null = null;

/** The polyfill must land before pdfjs-dist evaluates its module body. */
function loadPdfjs(): Promise<PdfjsModule> {
  pdfjsPromise ??= (async () => {
    installDomMatrixPolyfill();
    return import('pdfjs-dist/legacy/build/pdf.mjs');
  })();
  return pdfjsPromise;
}

/** Loads PDFs page by page with pdfjs-dist; each page becomes a `DocumentPage`. */
export class PdfLoader implements FileLoaderInterface {
  async loadPages(filePath: string): Promise<DocumentPage[]> {
    try {
      const { getDocument } = await loadPdfjs();
      const buffer = await readFile(filePath);
      const pdf = await getDocument({
        data: new Uint8Array(buffer.buffer, buffer.byteOffset, buffer.length),
        useSystemFonts: true,
      }).promise;

      const pages: DocumentPage[] = [];
      for (let index = 1; index <= pdf.numPages; index += 1) {
        const page = await pdf.getPage(index);
        const content = await page.getTextContent();

        let lastY: number | undefined;
        const parts: string[] = [];
        for (const item of content.items) {
          if (!('str' in item)) continue;
          parts.push(lastY === undefined || item.transform[5] === lastY ? item.str : `\n${item.str}`);
          lastY = item.transform[5];
        }

        const pageText = parts.join('');
        const lineCount = pageText.split('\n').length;
        pages.push({
          charCount: pageText.length,
          lineCount,
          metadata: { lineNumberEnd: lineCount, lineNumberStart: 1, pageNumber: index },
          pageContent: pageText,
        });
      }

      await pdf.destroy();
      return pages;
    } catch (error) {
      return [createErrorPage('PDF file', error)];
    }
  }

  async aggregateContent(pages: DocumentPage[]): Promise<string> {
    return pages.map((page) => page.pageContent).join('\n\n');
  }
}
