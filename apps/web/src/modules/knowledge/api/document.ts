import { trpcClient } from '@/lib/trpc';
import type { DocumentItem } from '@mera/types';

type ProgressCallback = (percent: number) => void;
type XhrCallback = (xhr: XMLHttpRequest) => void;

interface ApiError extends Error {
  status?: number;
}

interface OcrTextResponse {
  text?: string;
}

const WEBAPI_BASE_URL: string = import.meta.env.VITE_WEBAPI_URL || '/webapi';

class DocumentService {
  uploadDocuments(
    files: File[],
    onProgress?: ProgressCallback,
    scope = 'personal',
    onXhr?: XhrCallback,
    parentId?: string,
  ): Promise<DocumentItem[]> {
    return new Promise((resolve, reject) => {
      const formData = new FormData();
      files.forEach((file) => formData.append('files', file));

      const xhr = new XMLHttpRequest();
      xhr.withCredentials = true;

      if (onXhr) onXhr(xhr);

      xhr.upload.onprogress = (event) => {
        if (event.lengthComputable && onProgress) {
          onProgress(Math.round((event.loaded / event.total) * 100));
        }
      };

      xhr.onload = () => {
        if (xhr.status >= 200 && xhr.status < 300) {
          try {
            resolve(JSON.parse(xhr.responseText));
          } catch {
            resolve([]);
          }
        } else {
          reject(new Error(xhr.responseText || 'Upload failed'));
        }
      };

      xhr.onerror = () => reject(new Error('Network error during upload'));
      xhr.onabort = () => reject(new Error('Upload aborted'));

      // `scope` is kept for wire compatibility; the server scopes by session.
      void scope;
      const parentParam = parentId ? `?parentId=${encodeURIComponent(parentId)}` : '';
      xhr.open('POST', `${WEBAPI_BASE_URL}/knowledge/documents/upload${parentParam}`);
      xhr.send(formData);
    });
  }

  async getDocuments(): Promise<DocumentItem[]> {
    return trpcClient.knowledge.documentList.query({});
  }

  async getDocument(documentId: string): Promise<DocumentItem> {
    return trpcClient.knowledge.documentGet.query({ documentId });
  }

  async getDocumentFileUrl(documentId: string): Promise<string> {
    const response = await fetch(`${WEBAPI_BASE_URL}/knowledge/documents/${documentId}/file`, {
      credentials: 'include',
    });
    if (response.status === 404) {
      const err: ApiError = new Error('Document not found');
      err.status = 404;
      throw err;
    }
    if (!response.ok) throw new Error('Failed to fetch file');
    const blob = await response.blob();
    return URL.createObjectURL(blob);
  }

  async getDocumentOcrText(documentId: string): Promise<OcrTextResponse> {
    const response = await fetch(`${WEBAPI_BASE_URL}/knowledge/documents/${documentId}/ocr`, {
      credentials: 'include',
    });
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    return (await response.json()) as OcrTextResponse;
  }

  async deleteDocument(documentId: string): Promise<void> {
    await trpcClient.knowledge.documentDelete.mutate({ documentId });
  }
}

export default new DocumentService();
