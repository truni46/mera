import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import * as xlsx from 'xlsx';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { UnsupportedFileTypeError, getFileType, loadFile } from '../index';

let dir: string;

beforeAll(async () => {
  dir = await mkdtemp(join(tmpdir(), 'mera-file-'));
});

afterAll(async () => {
  await rm(dir, { recursive: true, force: true });
});

describe('getFileType', () => {
  it('maps extensions to a parser', () => {
    expect(getFileType('notes.md')).toBe('txt');
    expect(getFileType('README')).toBe('txt');
    expect(getFileType('report.pdf')).toBe('pdf');
    expect(getFileType('letter.DOCX')).toBe('docx');
    expect(getFileType('book.xlsx')).toBe('excel');
    expect(getFileType('book.xls')).toBe('excel');
    expect(getFileType('deck.pptx')).toBe('pptx');
  });

  it('returns undefined for a type without a parser', () => {
    expect(getFileType('archive.zip')).toBeUndefined();
    expect(getFileType('image.png')).toBeUndefined();
  });

  it('treats text-readable source files as txt', () => {
    expect(getFileType('main.ts')).toBe('txt');
    expect(getFileType('data.json')).toBe('txt');
  });
});

describe('loadFile', () => {
  it('loads a markdown file as a single page', async () => {
    const path = join(dir, 'notes.md');
    await writeFile(path, '# Title\n\nBody line.', 'utf8');

    const doc = await loadFile(path);

    expect(doc.filename).toBe('notes.md');
    expect(doc.fileType).toBe('md');
    expect(doc.pages).toHaveLength(1);
    expect(doc.content).toBe('# Title\n\nBody line.');
    expect(doc.totalCharCount).toBe(doc.content.length);
    expect(doc.totalLineCount).toBe(3);
    expect(doc.pages[0]?.metadata.error).toBeUndefined();
  });

  it('strips a UTF-8 BOM', async () => {
    const path = join(dir, 'bom.txt');
    await writeFile(path, '\uFEFFhello', 'utf8');

    const doc = await loadFile(path);

    expect(doc.content).toBe('hello');
  });

  it('throws for an unsupported file type', async () => {
    const path = join(dir, 'archive.zip');
    await writeFile(path, 'not really a zip', 'utf8');

    await expect(loadFile(path)).rejects.toBeInstanceOf(UnsupportedFileTypeError);
  });

  it('captures a parse failure as a page error instead of throwing', async () => {
    const path = join(dir, 'broken.pdf');
    await writeFile(path, 'not a real pdf', 'utf8');

    const doc = await loadFile(path);

    expect(doc.pages).toHaveLength(1);
    expect(doc.pages[0]?.metadata.error).toBeTruthy();
    expect(doc.totalCharCount).toBe(0);
  });

  it('splits an Excel workbook into one page per sheet with a Markdown table', async () => {
    const path = join(dir, 'people.xlsx');
    const workbook = xlsx.utils.book_new();
    xlsx.utils.book_append_sheet(
      workbook,
      xlsx.utils.aoa_to_sheet([
        ['Name', 'Age'],
        ['Ana', 3],
        ['Bao', 5],
      ]),
      'People',
    );
    xlsx.utils.book_append_sheet(
      workbook,
      xlsx.utils.aoa_to_sheet([['Score'], [10]]),
      'Scores',
    );
    xlsx.writeFile(workbook, path);

    const doc = await loadFile(path);

    expect(doc.pages).toHaveLength(2);
    expect(doc.pages[0]?.metadata.sheetName).toBe('People');
    expect(doc.content).toContain('## People');
    expect(doc.content).toContain('| Name | Age |');
    expect(doc.content).toContain('| Ana | 3 |');
    expect(doc.content).toContain('## Scores');
  });
});
