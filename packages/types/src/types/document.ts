// Named DocumentItem (not `Document`) to avoid colliding with the DOM lib's
// global `Document` type — most component files also reference the global
// `document` object, and a local `Document` interface shadows/conflicts with it.
export interface DocumentItem {
  id: string;
  filename: string;
  fileType?: string | null;
  fileSize?: number | null;
  parentId?: string | null;
  embeddingStatus?: string | null;
  embeddingError?: string | null;
  scope?: string | null;
  ownerId?: string | null;
  ownerType?: string | null;
  storedFilename?: string | null;
  chunkCount?: number | null;
  pageCount?: number | null;
  summary?: string | null;
  summaryStatus?: string | null;
  description?: string | null;
  tags?: string[] | null;
  ocrStatus?: string | null;
  isScanned?: boolean | null;
  createdAt?: string | null;
  updatedAt?: string | null;
  // Columns the Python service returns because it selects `*`. The client does
  // not read them, but they stay on the wire so both services agree.
  projectId?: string | null;
  userId?: string | null;
  filePath?: string | null;
  contentHash?: string | null;
  ocrFilePath?: string | null;
  metadata?: Record<string, unknown> | null;
}
