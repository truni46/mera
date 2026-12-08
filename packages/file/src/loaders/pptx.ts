import AdmZip from 'adm-zip';
import { DOMParser } from '@xmldom/xmldom';
import type { DocumentPage, FileLoaderInterface } from '../types';
import { createErrorPage } from '../utils';

const SLIDE_ENTRY = /^ppt\/slides\/slide(\d+)\.xml$/;

function slideNumber(entryName: string): number {
  const match = entryName.match(SLIDE_ENTRY);
  return match ? Number(match[1]) : Number.POSITIVE_INFINITY;
}

/** Extracts the visible text of a slide XML, one line per paragraph. */
function slideText(xml: string): string {
  const document = new DOMParser().parseFromString(xml, 'text/xml');
  const paragraphs = document.getElementsByTagName('a:p');

  return Array.from({ length: paragraphs.length }, (_, index) => paragraphs[index]!)
    .map((paragraph) =>
      Array.from(paragraph.getElementsByTagName('a:t'))
        .map((node) => node.textContent ?? '')
        .join(''),
    )
    .filter((line) => line.length > 0)
    .join('\n');
}

/** Loads PowerPoint files (.pptx); each slide becomes a page. */
export class PptxLoader implements FileLoaderInterface {
  async loadPages(filePath: string): Promise<DocumentPage[]> {
    try {
      const slides = new AdmZip(filePath)
        .getEntries()
        .filter((entry) => SLIDE_ENTRY.test(entry.entryName))
        .sort((a, b) => slideNumber(a.entryName) - slideNumber(b.entryName));

      if (slides.length === 0) {
        return [createErrorPage('PPTX file', 'no slides found')];
      }

      return slides.map((entry, index) => {
        const pageContent = slideText(entry.getData().toString('utf8'));
        return {
          charCount: pageContent.length,
          lineCount: pageContent.split('\n').length,
          metadata: { pageNumber: index + 1, slideNumber: index + 1 },
          pageContent,
        };
      });
    } catch (error) {
      return [createErrorPage('PPTX file', error)];
    }
  }

  async aggregateContent(pages: DocumentPage[]): Promise<string> {
    return pages.map((page) => page.pageContent).join('\n\n');
  }
}
