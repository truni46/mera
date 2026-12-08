import type { FileLoaderInterface, SupportedFileType } from '../types';
import { TextLoader } from './text';

type LoaderClass = new () => FileLoaderInterface;

// Heavy parsers stay behind a dynamic import so a text-only upload never loads
// pdfjs-dist, mammoth, xlsx or the XML/zip stack.
const LAZY_LOADERS: Record<Exclude<SupportedFileType, 'txt'>, () => Promise<LoaderClass>> = {
  pdf: async () => (await import('./pdf')).PdfLoader,
  docx: async () => (await import('./docx')).DocxLoader,
  excel: async () => (await import('./excel')).ExcelLoader,
  pptx: async () => (await import('./pptx')).PptxLoader,
};

export async function getFileLoader(fileType: SupportedFileType): Promise<LoaderClass> {
  if (fileType === 'txt') return TextLoader;
  return LAZY_LOADERS[fileType]();
}

export { TextLoader } from './text';
