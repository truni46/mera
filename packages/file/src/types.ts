/** File types with a dedicated parser. Everything else that is text-readable uses `txt`. */
export type SupportedFileType = 'txt' | 'pdf' | 'docx' | 'excel' | 'pptx';

export interface PageMetadata {
  [key: string]: unknown;
  /** Error captured while loading this page; the page content is then empty. */
  error?: string;
  lineNumberEnd?: number;
  lineNumberStart?: number;
  pageNumber?: number;
  sectionTitle?: string;
  sheetName?: string;
  slideNumber?: number;
}

/** A logical unit of a file: a PDF page, an Excel sheet, a slide, or the whole text. */
export interface DocumentPage {
  charCount: number;
  lineCount: number;
  metadata: PageMetadata;
  pageContent: string;
}

export interface FileDocumentMetadata {
  [key: string]: unknown;
  author?: string;
  /** Set when the whole file failed to load. */
  error?: string;
  title?: string;
}

/** A loaded file: aggregated content plus the pages it was built from. */
export interface FileDocument {
  content: string;
  createdTime: Date;
  fileType: string;
  filename: string;
  metadata: FileDocumentMetadata;
  modifiedTime: Date;
  pages: DocumentPage[];
  source: string;
  totalCharCount: number;
  totalLineCount: number;
}

/** Optional metadata that overrides what is read from the filesystem. */
export interface FileMetadata {
  createdTime?: Date;
  fileType?: string;
  filename?: string;
  modifiedTime?: Date;
  source?: string;
}

export interface FileLoaderInterface {
  /** Flattens the pages into the document's single `content` string. */
  aggregateContent: (pages: DocumentPage[]) => Promise<string>;
  /** Reads the file and splits it into logical pages, one per natural unit. */
  loadPages: (filePath: string) => Promise<DocumentPage[]>;
}
