import { useState, useEffect, useCallback } from 'react';
import { FiX, FiCopy, FiCheck, FiZoomIn, FiZoomOut, FiAlignLeft } from 'react-icons/fi';
import documentService from '../../services/documentService';
import PDFViewer from '../viewer/PDFViewer';
import type { DocumentItem } from '../../types';

interface ImageViewerProps {
  fileUrl: string | null;
}

function ImageViewer({ fileUrl }: ImageViewerProps) {
  if (!fileUrl)
    return (
      <div className="flex h-full items-center justify-center text-sm text-gray-400">
        Loading...
      </div>
    );
  return (
    <div className="flex h-full items-center justify-center overflow-auto bg-gray-100 p-4">
      <img src={fileUrl} alt="Document" className="max-w-full rounded object-contain shadow-md" />
    </div>
  );
}

interface OcrPage {
  pageNum: number | null;
  content: string;
}

interface OcrTextPanelProps {
  text: string;
  loading: boolean;
  error: string | null;
}

function OcrTextPanel({ text, loading, error }: OcrTextPanelProps) {
  const [copied, setCopied] = useState(false);

  const handleCopy = useCallback(() => {
    if (!text) return;
    navigator.clipboard.writeText(text).then(() => {
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    });
  }, [text]);

  // Parse page markers written by saveOcrText: "=== Page N ===\n..."
  const pages: OcrPage[] = text
    ? (() => {
        const parts = text.split(/^=== Page (\d+) ===\s*$/m);
        // parts = [before, pageNum, content, pageNum, content, ...]
        const result: OcrPage[] = [];
        for (let i = 1; i < parts.length; i += 2) {
          const pageNum = parseInt(parts[i], 10);
          const content = (parts[i + 1] || '').trim();
          result.push({ pageNum, content });
        }
        // fallback: old format without markers — treat as single block
        if (result.length === 0 && text.trim()) {
          result.push({ pageNum: null, content: text.trim() });
        }
        return result;
      })()
    : [];

  return (
    <div className="flex h-full flex-col">
      <div className="flex shrink-0 items-center justify-between border-b border-gray-200 bg-gray-50/60 px-4 py-2.5">
        <div className="flex items-center gap-2">
          <FiAlignLeft size={14} className="text-indigo-500" />
          <span className="text-text-secondary text-xs font-semibold tracking-wider uppercase">
            OCR Result
          </span>
          {text && (
            <span className="text-text-muted rounded bg-gray-100 px-1.5 py-0.5 text-xs">
              {text.length.toLocaleString()} chars
            </span>
          )}
        </div>
        <button
          onClick={handleCopy}
          disabled={!text}
          className="text-text-secondary flex items-center gap-1.5 rounded-md border border-gray-200 bg-white px-2.5 py-1 text-xs transition-colors hover:bg-gray-50 disabled:cursor-not-allowed disabled:opacity-40"
          title="Copy all text"
        >
          {copied ? <FiCheck size={12} className="text-green-500" /> : <FiCopy size={12} />}
          {copied ? 'Copied' : 'Copy'}
        </button>
      </div>

      <div className="custom-scrollbar flex-1 overflow-auto bg-white">
        {loading ? (
          <div className="flex h-full flex-col items-center justify-center gap-3">
            <div className="h-6 w-6 animate-spin rounded-full border-2 border-indigo-500 border-t-transparent" />
            <p className="text-text-secondary text-sm">Loading OCR text...</p>
          </div>
        ) : error ? (
          <div className="flex h-full items-center justify-center px-6">
            <p className="text-center text-sm text-red-400">{error}</p>
          </div>
        ) : pages.length === 0 ? (
          <div className="flex h-full items-center justify-center">
            <p className="text-sm text-gray-400">No OCR text available.</p>
          </div>
        ) : (
          <div className="space-y-0 p-5">
            {pages.map(({ pageNum, content }, i) => (
              <div key={i}>
                {i > 0 && <div className="my-4 h-px bg-gray-100" />}
                {pageNum !== null && (
                  <div className="mb-2 flex items-center gap-2 select-none">
                    <span className="rounded-full bg-indigo-50 px-2 py-0.5 text-[10px] font-semibold text-indigo-400">
                      Page {pageNum}
                    </span>
                  </div>
                )}
                <pre className="font-[inherit] text-sm leading-relaxed wrap-break-word whitespace-pre-wrap text-gray-800">
                  {content || <span className="text-gray-300 italic">(empty)</span>}
                </pre>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}

interface OcrViewerModalProps {
  document: DocumentItem;
  onClose: () => void;
}

export default function OcrViewerModal({ document, onClose }: OcrViewerModalProps) {
  const [fileUrl, setFileUrl] = useState<string | null>(null);
  const [fileError, setFileError] = useState<string | null>(null);
  const [scale, setScale] = useState(1.0);
  const [ocrText, setOcrText] = useState('');
  const [ocrLoading, setOcrLoading] = useState(true);
  const [ocrError, setOcrError] = useState<string | null>(null);

  const zoomIn = useCallback(
    () => setScale((s) => Math.min(3.0, parseFloat((s + 0.1).toFixed(1)))),
    [],
  );
  const zoomOut = useCallback(
    () => setScale((s) => Math.max(0.2, parseFloat((s - 0.1).toFixed(1)))),
    [],
  );

  const fileType = document?.fileType || '';
  const isPdf = fileType === 'pdf';
  const isImage = ['png', 'jpg', 'jpeg', 'bmp', 'webp', 'tiff'].includes(fileType);

  useEffect(() => {
    let objectUrl: string | null = null;
    documentService
      .getDocumentFileUrl(document.id)
      .then((url) => {
        objectUrl = url;
        setFileUrl(url);
      })
      .catch(() => setFileError('Could not load original file.'));
    return () => {
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    };
  }, [document.id]);

  useEffect(() => {
    setOcrLoading(true);
    setOcrError(null);
    documentService
      .getDocumentOcrText(document.id)
      .then((data) => setOcrText(data.text || ''))
      .catch(() => setOcrError('OCR text not available for this document.'))
      .finally(() => setOcrLoading(false));
  }, [document.id]);

  return (
    <div
      className="fixed inset-0 z-100 flex items-center justify-center bg-black/50 pl-64"
      onClick={onClose}
    >
      <div
        className="flex h-[90vh] w-[92vw] max-w-7xl flex-col overflow-hidden rounded-xl bg-white shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="border-border flex shrink-0 items-center justify-between border-b px-5 py-3">
          <div className="flex min-w-0 items-center gap-2.5">
            <span className="shrink-0 rounded bg-indigo-100 px-2 py-0.5 text-xs font-semibold tracking-wide text-indigo-700">
              OCR
            </span>
            <h2 className="truncate text-sm font-semibold" title={document.filename}>
              {document.filename}
            </h2>
          </div>
          <div className="flex shrink-0 items-center gap-1">
            {isPdf && (
              <>
                <button
                  onClick={zoomOut}
                  className="text-text-secondary hover:text-text-primary rounded-md p-1.5 transition-colors hover:bg-gray-100"
                  title="Zoom out"
                >
                  <FiZoomOut size={15} />
                </button>
                <span className="text-text-secondary w-10 text-center text-xs font-medium tabular-nums">
                  {Math.round(scale * 100)}%
                </span>
                <button
                  onClick={zoomIn}
                  className="text-text-secondary hover:text-text-primary rounded-md p-1.5 transition-colors hover:bg-gray-100"
                  title="Zoom in"
                >
                  <FiZoomIn size={15} />
                </button>
                <div className="mx-1 h-4 w-px bg-gray-200" />
              </>
            )}
            <button
              onClick={onClose}
              className="text-text-secondary rounded-md p-1.5 transition-colors hover:bg-gray-100"
            >
              <FiX size={18} />
            </button>
          </div>
        </div>

        {/* Sub-header labels */}
        <div className="border-border flex shrink-0 border-b">
          <div className="border-border flex-3 border-r bg-gray-50/50 px-5 py-2">
            <span className="text-text-muted text-[11px] font-semibold tracking-wider uppercase">
              Original Document
            </span>
          </div>
          <div className="flex-2 bg-gray-50/50 px-5 py-2">
            <span className="text-text-muted text-[11px] font-semibold tracking-wider uppercase">
              OCR Extracted Text
            </span>
          </div>
        </div>

        {/* Split body */}
        <div className="flex flex-1 overflow-hidden">
          {/* Left: original document */}
          <div className="border-border flex-3 overflow-hidden border-r">
            {fileError ? (
              <div className="flex h-full items-center justify-center text-sm text-red-400">
                {fileError}
              </div>
            ) : isPdf && fileUrl ? (
              <PDFViewer fileUrl={fileUrl} scale={scale} onScaleChange={setScale} />
            ) : isImage ? (
              <ImageViewer fileUrl={fileUrl} />
            ) : (
              <div className="flex h-full items-center justify-center text-sm text-gray-400">
                Preview not available for this file type.
              </div>
            )}
          </div>

          {/* Right: OCR text */}
          <div className="flex-2 overflow-hidden">
            <OcrTextPanel text={ocrText} loading={ocrLoading} error={ocrError} />
          </div>
        </div>
      </div>
    </div>
  );
}
