import { useState, useEffect } from 'react';
import { useDelayedSpinner } from '../../hooks/useDelayedSpinner';

interface TextViewerProps {
  fileUrl: string;
}

export default function TextViewer({ fileUrl }: TextViewerProps) {
  const [content, setContent] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const showSpinner = useDelayedSpinner(content === null && !error);

  useEffect(() => {
    if (!fileUrl) return;
    setContent(null);
    setError(null);
    fetch(fileUrl)
      .then((res) => res.text())
      .then((text) => setContent(text))
      .catch(() => setError('Could not load text file.'));
  }, [fileUrl]);

  if (error) {
    return (
      <div className="flex h-full items-center justify-center">
        <div className="flex items-center gap-2 rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-600">
          <svg className="h-4 w-4 shrink-0" fill="none" stroke="currentColor" viewBox="0 0 24 24">
            <path
              strokeLinecap="round"
              strokeLinejoin="round"
              strokeWidth={2}
              d="M12 8v4m0 4h.01M21 12a9 9 0 11-18 0 9 9 0 0118 0z"
            />
          </svg>
          {error}
        </div>
      </div>
    );
  }

  if (content === null) {
    return showSpinner ? (
      <div className="flex h-full flex-col items-center justify-center gap-3">
        <div className="border-primary h-8 w-8 animate-spin rounded-full border-[3px] border-t-transparent" />
        <span className="text-sm text-gray-500">Loading file...</span>
      </div>
    ) : null;
  }

  const lines = content.split('\n');

  return (
    <div className="flex h-full overflow-hidden bg-gray-50 font-mono text-sm">
      <div
        className="shrink-0 overflow-hidden border-r border-gray-200 bg-gray-100 px-3 py-4 text-right text-gray-400 select-none"
        style={{ minWidth: '3.5rem' }}
      >
        {lines.map((_, i) => (
          <div key={i} className="leading-6">
            {i + 1}
          </div>
        ))}
      </div>
      <div className="custom-scrollbar flex-1 overflow-auto px-4 py-4">
        <pre className="leading-6 whitespace-pre text-gray-800">{content}</pre>
      </div>
    </div>
  );
}
