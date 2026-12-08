import { useState, useEffect, useCallback } from 'react';
import { FiX, FiFileText, FiDownload, FiZoomIn, FiZoomOut } from 'react-icons/fi';
import documentService from '../../services/documentService';
import PDFViewer from '../viewer/PDFViewer';
import WordViewer from '../viewer/WordViewer';
import ExcelViewer from '../viewer/ExcelViewer';
import TextViewer from '../viewer/TextViewer';
import TSVViewer from '../viewer/TSVViewer';
import MarkdownViewer from '../viewer/MarkdownViewer';
import type { DocumentItem } from '../../types';

function parsePageLabel(str?: string | number | null): number {
  if (!str) return 1;
  const n = parseInt(String(str), 10);
  if (!isNaN(n) && n > 0) return n;
  // Roman numeral fallback (handles i, iv, viii, xii, etc.)
  const romanMap: Record<string, number> = { I: 1, V: 5, X: 10, L: 50, C: 100, D: 500, M: 1000 };
  const upper = String(str).trim().toUpperCase();
  let result = 0,
    prev = 0;
  for (let i = upper.length - 1; i >= 0; i--) {
    const val = romanMap[upper[i]];
    if (!val) return 1;
    if (val < prev) result -= val;
    else result += val;
    prev = val;
  }
  return result > 0 ? result : 1;
}

// The document may arrive as a full DocumentItem, or (before it's fully
// resolved, e.g. right after clicking a citation) as a placeholder skeleton
// with only filename/id — some legacy callers used `name` instead of
// `filename`, so both are supported here.
type ViewerDocument = Partial<DocumentItem> & { name?: string };

interface DocumentSideViewerProps {
  document?: ViewerDocument | null;
  pageStart?: string | number | null;
  pageEnd?: string | number | null;
  onClose: () => void;
}

export default function DocumentSideViewer({
  document,
  pageStart,
  pageEnd,
  onClose,
}: DocumentSideViewerProps) {
  const [fileUrl, setFileUrl] = useState<string | null>(null);
  const [fileError, setFileError] = useState<string | null>(null);
  const [scale, setScale] = useState(0.7);

  // Compute initial page — supports Arabic numbers and Roman numerals (viii → 8)
  const initialPage = parsePageLabel(pageStart);

  // Label shown in header
  const pageLabel = pageStart
    ? pageEnd
      ? `Pages ${pageStart}–${pageEnd}`
      : `Page ${pageStart}`
    : null;

  const zoomIn = useCallback(
    () => setScale((s) => Math.min(3.0, parseFloat((s + 0.1).toFixed(1)))),
    [],
  );
  const zoomOut = useCallback(
    () => setScale((s) => Math.max(0.2, parseFloat((s - 0.1).toFixed(1)))),
    [],
  );

  // Safety check just in case document is malformed or just a filename skeleton
  const filename = document?.filename || document?.name || 'document';
  const fileType = document?.fileType || filename.split('.').pop()?.toLowerCase();

  const isPdf = fileType === 'pdf';
  const isWord = fileType === 'docx' || fileType === 'doc';
  const isExcel = fileType === 'xlsx' || fileType === 'xls' || fileType === 'csv';
  const isText = fileType === 'txt';
  const isTsv = fileType === 'tsv';
  const isMarkdown = fileType === 'md';

  useEffect(() => {
    if (!document?.id) return;

    // Reset state when switching to a different document
    setFileUrl(null);
    setFileError(null);
    setScale(0.7);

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
  }, [document?.id]);

  if (!document) return null;

  return (
    <div className="m-1.5 flex h-full translate-x-0 transform flex-col overflow-hidden rounded-2xl border border-gray-300 bg-white shadow-xl transition-all duration-300">
      {/* Header */}
      <div className="border-border flex items-center justify-between border-b bg-gray-50/50 px-4 py-3">
        <div className="flex items-center gap-3 overflow-hidden">
          <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border bg-white shadow-sm">
            {isPdf ? (
              <FiFileText className="text-orange-500" />
            ) : isWord ? (
              <FiFileText className="text-blue-500" />
            ) : isExcel ? (
              <FiFileText className="text-green-500" />
            ) : (
              <FiFileText className="text-gray-500" />
            )}
          </div>
          <div className="flex min-w-0 flex-col">
            <h3 className="text-text-primary truncate text-sm font-semibold" title={filename}>
              {filename}
            </h3>
            {pageLabel && (
              <span className="text-text-secondary text-[11px] font-medium">{pageLabel}</span>
            )}
          </div>
        </div>
        <div className="flex items-center gap-1">
          {(isPdf || isWord) && (
            <>
              <button
                onClick={zoomOut}
                className="text-text-secondary hover:text-text-primary rounded-md p-1.5 transition-colors hover:bg-gray-100"
                title="Zoom out (or Ctrl+Scroll)"
              >
                <FiZoomOut size={16} />
              </button>
              <span className="text-text-secondary w-10 text-center text-xs font-medium tabular-nums">
                {Math.round(scale * 100)}%
              </span>
              <button
                onClick={zoomIn}
                className="text-text-secondary hover:text-text-primary rounded-md p-1.5 transition-colors hover:bg-gray-100"
                title="Zoom in (or Ctrl+Scroll)"
              >
                <FiZoomIn size={16} />
              </button>
              <div className="mx-1 h-4 w-px bg-gray-300"></div>
            </>
          )}
          <button
            onClick={onClose}
            className="text-text-secondary rounded-md p-1.5 transition-colors hover:bg-red-50 hover:text-red-500"
            title="Close viewer"
          >
            <FiX size={18} />
          </button>
        </div>
      </div>

      {/* Viewer Body */}
      <div className="relative flex-1 overflow-hidden bg-gray-100/50">
        {!document.id ? (
          <div className="flex h-full items-center justify-center text-sm text-gray-400">
            Unable to preview. No document provided.
          </div>
        ) : fileError ? (
          <div className="flex h-full items-center justify-center text-sm text-red-500">
            {fileError}
          </div>
        ) : !fileUrl ? null : isPdf ? (
          <PDFViewer
            fileUrl={fileUrl}
            initialPage={initialPage}
            scale={scale}
            onScaleChange={setScale}
          />
        ) : isWord ? (
          <WordViewer
            fileUrl={fileUrl}
            initialPage={initialPage}
            scale={scale}
            onScaleChange={setScale}
          />
        ) : isExcel ? (
          <ExcelViewer fileUrl={fileUrl} />
        ) : isText ? (
          <TextViewer fileUrl={fileUrl} />
        ) : isTsv ? (
          <TSVViewer fileUrl={fileUrl} />
        ) : isMarkdown ? (
          <MarkdownViewer fileUrl={fileUrl} />
        ) : (
          <div className="flex h-full flex-col items-center justify-center gap-4">
            <FiFileText size={48} className="text-gray-300" />
            <p className="text-sm text-gray-500">Preview not available for this file type.</p>
            <a
              href={fileUrl}
              download={filename}
              className="bg-primary hover:bg-primary-dark flex items-center gap-2 rounded-lg px-4 py-2 text-sm text-white transition-colors"
            >
              <FiDownload size={16} />
              Download
            </a>
          </div>
        )}
      </div>
    </div>
  );
}
