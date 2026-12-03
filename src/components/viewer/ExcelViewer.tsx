import { useState, useEffect } from 'react';
import * as XLSX from 'xlsx';
import { useDelayedSpinner } from '../../hooks/useDelayedSpinner';

interface Sheet {
  name: string;
  rows: unknown[][];
}

interface ExcelViewerProps {
  fileUrl: string;
}

export default function ExcelViewer({ fileUrl }: ExcelViewerProps) {
  const [sheets, setSheets] = useState<Sheet[] | null>(null);
  const [activeSheet, setActiveSheet] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const showSpinner = useDelayedSpinner(sheets === null && !error);

  useEffect(() => {
    if (!fileUrl) return;
    setSheets(null);
    setError(null);
    setActiveSheet(0);
    fetch(fileUrl)
      .then((res) => res.arrayBuffer())
      .then((buf) => {
        const workbook = XLSX.read(buf, { type: 'array' });
        const parsed: Sheet[] = workbook.SheetNames.map((name) => ({
          name,
          rows: XLSX.utils.sheet_to_json(workbook.Sheets[name], {
            header: 1,
            defval: '',
          }) as unknown[][],
        }));
        setSheets(parsed);
      })
      .catch(() => setError('Could not render Excel file.'));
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

  if (!sheets) {
    return showSpinner ? (
      <div className="flex h-full flex-col items-center justify-center gap-3">
        <div className="border-primary h-8 w-8 animate-spin rounded-full border-[3px] border-t-transparent" />
        <span className="text-sm text-gray-500">Loading spreadsheet...</span>
      </div>
    ) : null;
  }

  const currentRows = sheets[activeSheet]?.rows || [];
  const headers = currentRows[0] || [];
  const dataRows = currentRows.slice(1);

  return (
    <div className="flex h-full flex-col overflow-hidden">
      {sheets.length > 1 && (
        <div className="flex shrink-0 gap-1 border-b border-gray-200 bg-gray-50 px-4 pt-3">
          {sheets.map((sheet, i) => (
            <button
              key={sheet.name}
              onClick={() => setActiveSheet(i)}
              className={`rounded-t border-b-2 px-3 py-1.5 text-xs transition-colors ${
                i === activeSheet
                  ? 'border-primary text-primary bg-white font-medium'
                  : 'text-text-secondary hover:text-primary border-transparent'
              }`}
            >
              {sheet.name}
            </button>
          ))}
        </div>
      )}
      <div className="custom-scrollbar flex-1 overflow-auto">
        <table className="w-max min-w-full border-collapse text-xs">
          <thead className="sticky top-0 z-10 bg-gray-100">
            <tr>
              {headers.map((h, i) => (
                <th
                  key={i}
                  className="border border-gray-300 px-3 py-2 text-left font-medium whitespace-nowrap text-gray-700"
                >
                  {String(h)}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {dataRows.map((row, ri) => (
              <tr key={ri} className="hover:bg-blue-50">
                {headers.map((_, ci) => (
                  <td
                    key={ci}
                    className="border border-gray-200 px-3 py-1.5 whitespace-nowrap text-gray-700"
                  >
                    {String(row[ci] ?? '')}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <div className="shrink-0 border-t border-gray-200 bg-gray-50 px-4 py-2 text-xs text-gray-400">
        {dataRows.length} rows · {headers.length} columns
      </div>
    </div>
  );
}
