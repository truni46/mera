import { useState, useEffect, useRef } from 'react';
import documentService from '../../services/documentService';
import DocumentUploadZone from './DocumentUploadZone';
import type { DocumentItem } from '../../types';
import spinner from '../../assets/svg/spinner.svg';

function formatDate(dateStr?: string): string {
  if (!dateStr) return '';
  return new Date(dateStr).toLocaleString();
}

interface DocumentPickerModalProps {
  onConfirm: (docs: DocumentItem[]) => void;
  onClose: () => void;
  selectedIds?: string[];
}

export default function DocumentPickerModal({
  onConfirm,
  onClose,
  selectedIds = [],
}: DocumentPickerModalProps) {
  const [documents, setDocuments] = useState<DocumentItem[]>([]);
  const [query, setQuery] = useState('');
  const [loading, setLoading] = useState(true);
  const [localSelected, setLocalSelected] = useState(new Set(selectedIds));
  const cardRef = useRef<HTMLDivElement>(null);
  const searchRef = useRef<HTMLInputElement>(null);

  const [isUploading, setIsUploading] = useState(false);

  const loadDocs = async () => {
    setLoading(true);
    try {
      const docs = await documentService.getDocuments();
      setDocuments(docs || []);
    } catch (e) {
      console.error('DocumentPickerModal: failed to load documents', e);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadDocs();
  }, []);

  useEffect(() => {
    const handleClickOutside = (e: MouseEvent) => {
      if (cardRef.current && !cardRef.current.contains(e.target as Node)) {
        onClose();
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, [onClose]);

  const toggleDoc = (docId: string) => {
    setLocalSelected((prev) => {
      const next = new Set(prev);
      if (next.has(docId)) next.delete(docId);
      else next.add(docId);
      return next;
    });
  };

  const handleConfirm = () => {
    const confirmedDocs = documents.filter((d) => localSelected.has(d.id));
    onConfirm(confirmedDocs);
    onClose();
  };

  const filtered = documents.filter((d) => d.filename?.toLowerCase().includes(query.toLowerCase()));

  return (
    <div
      ref={cardRef}
      className="fixed bottom-[130px] left-1/2 z-50 flex w-[360px] max-w-[calc(100vw-32px)] -translate-x-1/2 flex-col overflow-hidden rounded-2xl border border-gray-200 bg-white shadow-2xl"
      style={{ maxHeight: '420px' }}
    >
      <div className="pointer-events-auto flex items-center gap-1.5 border-b border-gray-100 px-4 py-3">
        {isUploading ? (
          <button
            onClick={() => {
              setIsUploading(false);
              loadDocs();
            }}
            className="flex items-center gap-1 text-xs font-medium text-gray-600 transition-colors hover:text-gray-900"
          >
            <svg
              className="h-4 w-4 text-gray-500"
              fill="none"
              stroke="currentColor"
              viewBox="0 0 24 24"
            >
              <path
                strokeLinecap="round"
                strokeLinejoin="round"
                strokeWidth={2}
                d="M10 19l-7-7m0 0l7-7m-7 7h18"
              />
            </svg>
            Back to Documents
          </button>
        ) : (
          <>
            <svg
              className="h-3.5 w-3.5 shrink-0 text-gray-400"
              fill="none"
              stroke="currentColor"
              viewBox="0 0 24 24"
            >
              <path
                strokeLinecap="round"
                strokeLinejoin="round"
                strokeWidth={2}
                d="M3 12l2-2m0 0l7-7 7 7M5 10v10a1 1 0 001 1h3m10-11l2 2m-2-2v10a1 1 0 01-1 1h-3m-6 0a1 1 0 001-1v-4a1 1 0 011-1h2a1 1 0 011 1v4a1 1 0 001 1m-6 0h6"
              />
            </svg>
            <span className="text-xs text-gray-400">Root</span>
            <svg
              className="h-3 w-3 shrink-0 text-gray-300"
              fill="none"
              stroke="currentColor"
              viewBox="0 0 24 24"
            >
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 5l7 7-7 7" />
            </svg>
            <span className="text-xs font-medium text-gray-700">My Documents</span>
          </>
        )}
      </div>

      <div className="flex-1 overflow-y-auto">
        {isUploading ? (
          <div className="p-4">
            <DocumentUploadZone onUploadComplete={() => {}} />
          </div>
        ) : loading ? (
          <div className="flex flex-col items-center justify-center gap-2 py-10">
            <div className="h-8 w-8">
              <img src={spinner} alt="Loading" className="h-full w-full" />
            </div>
            <span className="text-sm text-gray-400">Loading...</span>
          </div>
        ) : filtered.length === 0 ? (
          <div className="flex flex-col items-center justify-center gap-1 py-10 text-sm text-gray-400">
            <span className="text-2xl">📂</span>
            <span>{query ? 'No documents match.' : 'No documents in your library.'}</span>
          </div>
        ) : (
          <ul>
            {filtered.map((doc) => {
              const isSelected = localSelected.has(doc.id);
              return (
                <li key={doc.id}>
                  <button
                    onClick={() => toggleDoc(doc.id)}
                    className={`flex w-full items-center gap-3 px-4 py-3 text-left transition-colors hover:bg-gray-50 ${isSelected ? 'bg-blue-50/60' : ''}`}
                  >
                    <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-md bg-gray-100">
                      <svg
                        className="h-4 w-4 text-gray-500"
                        fill="none"
                        stroke="currentColor"
                        viewBox="0 0 24 24"
                      >
                        <path
                          strokeLinecap="round"
                          strokeLinejoin="round"
                          strokeWidth={1.5}
                          d="M9 12h6m-6 4h6m2 5H7a2 2 0 01-2-2V5a2 2 0 012-2h5.586a1 1 0 01.707.293l5.414 5.414a1 1 0 01.293.707V19a2 2 0 01-2 2z"
                        />
                      </svg>
                    </div>
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-xs font-medium text-gray-800">{doc.filename}</p>
                      <p className="mt-0.5 text-xs text-gray-400">
                        {(doc.pageCount ?? 0) > 0 ? `${doc.pageCount} pages` : '... pages'}
                        {doc.createdAt ? ` · ${formatDate(doc.createdAt)}` : ''}
                      </p>
                    </div>
                    {isSelected && (
                      <svg
                        className="h-4 w-4 shrink-0 text-gray-700"
                        fill="none"
                        stroke="currentColor"
                        viewBox="0 0 24 24"
                      >
                        <path
                          strokeLinecap="round"
                          strokeLinejoin="round"
                          strokeWidth={2.5}
                          d="M5 13l4 4L19 7"
                        />
                      </svg>
                    )}
                  </button>
                </li>
              );
            })}
          </ul>
        )}
      </div>

      {!isUploading && (
        <>
          <div className="flex items-center gap-2 border-t border-gray-100 px-3 py-2">
            <svg
              className="h-4 w-4 shrink-0 text-gray-400"
              fill="none"
              stroke="currentColor"
              viewBox="0 0 24 24"
            >
              <path
                strokeLinecap="round"
                strokeLinejoin="round"
                strokeWidth={2}
                d="M21 21l-6-6m2-5a7 7 0 11-14 0 7 7 0 0114 0z"
              />
            </svg>
            <input
              ref={searchRef}
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search documents..."
              className="flex-1 bg-transparent text-xs text-gray-700 outline-none placeholder:text-gray-400"
            />
            <button
              onClick={() => setIsUploading(true)}
              className="flex shrink-0 items-center gap-1 rounded-lg border border-gray-200 px-2.5 py-1.5 text-xs text-gray-500 transition-colors hover:bg-gray-50"
            >
              <svg className="h-3.5 w-3.5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  strokeWidth={2}
                  d="M4 16v1a3 3 0 003 3h10a3 3 0 003-3v-1m-4-8l-4-4m0 0L8 8m4-4v12"
                />
              </svg>
              Upload
            </button>
          </div>

          <div className="flex items-center justify-between border-t border-gray-100 px-3 py-2">
            <button
              onClick={handleConfirm}
              className="flex items-center gap-1.5 text-xs text-gray-700 transition-colors hover:text-gray-900"
            >
              <svg className="h-4 w-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  strokeWidth={2}
                  d="M12 4v16m8-8H4"
                />
              </svg>
              <span>Add documents</span>
              {localSelected.size > 0 && (
                <span className="inline-flex h-5 w-5 items-center justify-center rounded-full bg-blue-600 text-[10px] font-bold text-white">
                  {localSelected.size}
                </span>
              )}
            </button>
            <button
              onClick={onClose}
              className="rounded-full p-1.5 text-gray-400 transition-colors hover:bg-gray-100"
              title="Close"
            >
              <svg className="h-4 w-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  strokeWidth={2}
                  d="M21 12a9 9 0 01-9 9m9-9a9 9 0 00-9-9m9 9H3m9 9a9 9 0 01-9-9m9 9c1.657 0 3-4.03 3-9s-1.343-9-3-9m0 18c-1.657 0-3-4.03-3-9s1.343-9 3-9m-9 9a9 9 0 019-9"
                />
              </svg>
            </button>
          </div>
        </>
      )}
    </div>
  );
}
