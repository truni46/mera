import { readFile } from 'node:fs/promises';
import mammoth from 'mammoth';
import type { DocumentPage, FileLoaderInterface } from '../types';
import { createErrorPage } from '../utils';

/** Loads Word documents (.docx) with mammoth; the extracted text is one page. */
export class DocxLoader implements FileLoaderInterface {
  async loadPages(filePath: string): Promise<DocumentPage[]> {
    try {
      const buffer = await readFile(filePath);
      const result = await mammoth.extractRawText({ buffer });
      const pageContent = result.value;
      const lineCount = pageContent.split('\n').length;

      return [
        {
          charCount: pageContent.length,
          lineCount,
          metadata: { pageNumber: 1 },
          pageContent,
        },
      ];
    } catch (error) {
      return [createErrorPage('DOCX file', error)];
    }
  }

  async aggregateContent(pages: DocumentPage[]): Promise<string> {
    return pages.map((page) => page.pageContent).join('\n\n');
  }
}
