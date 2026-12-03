import { useState, useEffect, useCallback } from 'react';
import {
  FiX,
  FiFileText,
  FiCalendar,
  FiBookOpen,
  FiDownload,
  FiZoomIn,
  FiZoomOut,
} from 'react-icons/fi';
import documentService from '../../services/documentService';
import PDFViewer from '../viewer/PDFViewer';
import WordViewer from '../viewer/WordViewer';
import ExcelViewer from '../viewer/ExcelViewer';
import TextViewer from '../viewer/TextViewer';
import TSVViewer from '../viewer/TSVViewer';
import MarkdownViewer from '../viewer/MarkdownViewer';
import DocumentStatusBadge from './DocumentStatusBadge';
import type { DocumentItem } from '../../types';

function formatDate(dateStr?: string | null): string {
  if (!dateStr) return '—';
  return new Date(dateStr).toLocaleDateString('en-US', {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
  });
}

interface DocumentDetailModalProps {
  document: DocumentItem;
  onClose: () => void;
}

export default function DocumentDetailModal({ document, onClose }: DocumentDetailModalProps) {
  const [fileUrl, setFileUrl] = useState<string | null>(null);
  const [fileError, setFileError] = useState<string | null>(null);
  const [scale, setScale] = useState(1.0);

  const zoomIn = useCallback(
    () => setScale((s) => Math.min(3.0, parseFloat((s + 0.1).toFixed(1)))),
    [],
  );
  const zoomOut = useCallback(
    () => setScale((s) => Math.max(0.2, parseFloat((s - 0.1).toFixed(1)))),
    [],
  );

  const fileType = document.fileType;
  const isPdf = fileType === 'pdf';
  const isWord = fileType === 'docx' || fileType === 'doc';
  const isExcel = fileType === 'xlsx' || fileType === 'xls' || fileType === 'csv';
  const isText = fileType === 'txt';
  const isTsv = fileType === 'tsv';
  const isMarkdown = fileType === 'md';

  useEffect(() => {
    let objectUrl: string | null = null;
    documentService
      .getDocumentFileUrl(document.id)
      .then((url) => {
        objectUrl = url;
        setFileUrl(url);
      })
      .catch((err: { status?: number }) =>
        setFileError(
          err.status === 404
            ? 'Document no longer exists or has been deleted.'
            : 'Could not load file preview.',
        ),
      );

    return () => {
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    };
  }, [document.id]);

  return (
    <div
      className="fixed inset-0 z-100 flex items-center justify-center bg-black/50 pl-64"
      onClick={onClose}
      style={{ marginTop: '0px' }}
    >
      <div
        className="flex h-[85vh] w-[90vw] max-w-5xl flex-col overflow-hidden rounded-xl bg-white shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="border-border flex items-center justify-between border-b px-6 py-4">
          <h2 className="text-lg font-semibold">Document Preview</h2>
          <div className="flex items-center gap-1">
            {isPdf && (
              <>
                <button
                  onClick={zoomOut}
                  className="text-text-secondary hover:text-text-primary rounded-md p-1.5 transition-colors hover:bg-gray-100"
                  title="Zoom out (Ctrl+Scroll)"
                >
                  <FiZoomOut size={16} />
                </button>
                <span className="text-text-secondary w-10 text-center text-xs font-medium tabular-nums">
                  {Math.round(scale * 100)}%
                </span>
                <button
                  onClick={zoomIn}
                  className="text-text-secondary hover:text-text-primary rounded-md p-1.5 transition-colors hover:bg-gray-100"
                  title="Zoom in (Ctrl+Scroll)"
                >
                  <FiZoomIn size={16} />
                </button>
                <div className="mx-1 h-4 w-px bg-gray-300"></div>
              </>
            )}
            <button onClick={onClose} className="rounded p-2 transition-colors hover:bg-gray-100">
              <FiX size={20} />
            </button>
          </div>
        </div>

        <div className="flex flex-1 overflow-hidden">
          <div className="border-border flex-1 overflow-hidden border-r">
            {fileError ? (
              <div className="flex h-full items-center justify-center text-sm text-red-500">
                {fileError}
              </div>
            ) : isPdf && fileUrl ? (
              <PDFViewer fileUrl={fileUrl} scale={scale} onScaleChange={setScale} />
            ) : isWord && fileUrl ? (
              <WordViewer fileUrl={fileUrl} />
            ) : isExcel && fileUrl ? (
              <ExcelViewer fileUrl={fileUrl} />
            ) : isText && fileUrl ? (
              <TextViewer fileUrl={fileUrl} />
            ) : isTsv && fileUrl ? (
              <TSVViewer fileUrl={fileUrl} />
            ) : isMarkdown && fileUrl ? (
              <MarkdownViewer fileUrl={fileUrl} />
            ) : !fileUrl ? null : (
              <div className="flex h-full flex-col items-center justify-center gap-4">
                <FiFileText size={48} className="text-gray-300" />
                <p className="text-sm text-gray-500">Preview not available for this file type.</p>
                <a
                  href={fileUrl}
                  download={document.filename}
                  className="bg-primary hover:bg-primary-dark flex items-center gap-2 rounded-lg px-4 py-2 text-sm text-white transition-colors"
                >
                  <FiDownload size={16} />
                  Download
                </a>
              </div>
            )}
          </div>

          <div className="w-80 shrink-0 space-y-6 overflow-y-auto p-6">
            <h3 className="text-lg font-semibold wrap-break-word">{document.filename}</h3>

            <div className="text-text-secondary space-y-3 text-sm">
              {(document.pageCount ?? 0) > 0 && (
                <div className="flex items-center gap-2">
                  <FiBookOpen size={16} />
                  <span>
                    Total pages: <strong className="text-text-primary">{document.pageCount}</strong>
                  </span>
                </div>
              )}
              <div className="flex items-center gap-2">
                <FiCalendar size={16} />
                <span>
                  Uploaded on:{' '}
                  <strong className="text-text-primary">{formatDate(document.createdAt)}</strong>
                </span>
              </div>
            </div>

            <div>
              <div className="mb-3 flex items-center justify-between">
                <h4 className="text-sm font-semibold">About this document</h4>
                <DocumentStatusBadge status={document.summaryStatus} />
              </div>

              {document.summaryStatus === 'completed' && document.summary ? (
                <p className="text-text-secondary text-sm leading-relaxed">{document.summary}</p>
              ) : document.summaryStatus === 'processing' ||
                document.summaryStatus === 'pending' ? (
                <div className="space-y-2">
                  <div className="h-3 w-full animate-pulse rounded bg-gray-200" />
                  <div className="h-3 w-4/5 animate-pulse rounded bg-gray-200" />
                  <div className="h-3 w-3/4 animate-pulse rounded bg-gray-200" />
                  <div className="h-3 w-2/3 animate-pulse rounded bg-gray-200" />
                </div>
              ) : (
                <p className="text-sm text-red-400">Summary generation failed.</p>
              )}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
