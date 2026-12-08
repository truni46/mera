import { readFile } from 'node:fs/promises';
import * as xlsx from 'xlsx';
import type { DocumentPage, FileLoaderInterface } from '../types';
import { createErrorPage } from '../utils';

/** Renders sheet rows as a Markdown table, escaping pipes and dropping blank columns. */
function sheetToMarkdownTable(rows: Record<string, unknown>[]): string {
  if (rows.length === 0) return '*Sheet is empty or contains no data.*';

  const toCell = (value: unknown) =>
    value === null || value === undefined ? '' : String(value).replaceAll('|', '\\|').trim();

  const headers = Object.keys(rows[0] ?? {}).filter(
    (header) => !header.startsWith('__EMPTY') || rows.some((row) => toCell(row[header]) !== ''),
  );
  if (headers.length === 0) return '*Sheet has headers but no data.*';

  const headerRow = `| ${headers.join(' | ')} |`;
  const separatorRow = `| ${headers.map(() => '---').join(' | ')} |`;
  const dataRows = rows
    .map((row) => headers.map((header) => toCell(row[header])))
    .filter((cells) => cells.some((cell) => cell !== ''))
    .map((cells) => `| ${cells.join(' | ')} |`)
    .join('\n');

  return `${headerRow}\n${separatorRow}\n${dataRows}`;
}

/** Loads Excel workbooks (.xlsx, .xls); each sheet becomes a page with a Markdown table. */
export class ExcelLoader implements FileLoaderInterface {
  async loadPages(filePath: string): Promise<DocumentPage[]> {
    try {
      const buffer = await readFile(filePath);
      const workbook = xlsx.read(buffer, { type: 'buffer' });

      const pages: DocumentPage[] = workbook.SheetNames.map((sheetName) => {
        const sheet = workbook.Sheets[sheetName];
        const rows = sheet
          ? xlsx.utils.sheet_to_json<Record<string, unknown>>(sheet, { defval: '' })
          : [];
        const pageContent = `## ${sheetName}\n\n${sheetToMarkdownTable(rows)}`;
        return {
          charCount: pageContent.length,
          lineCount: pageContent.split('\n').length,
          metadata: { sheetName },
          pageContent,
        };
      });

      return pages.length > 0 ? pages : [createErrorPage('Excel file', 'no sheets found')];
    } catch (error) {
      return [createErrorPage('Excel file', error)];
    }
  }

  async aggregateContent(pages: DocumentPage[]): Promise<string> {
    return pages.map((page) => page.pageContent).join('\n\n');
  }
}
