import { useState } from 'react';
import { FiChevronDown, FiChevronUp, FiX, FiCheck } from 'react-icons/fi';
import type { DocumentItem } from '../../types';

type SelectedDoc = DocumentItem & { active?: boolean };

interface DocumentListPanelProps {
  selectedDocs: SelectedDoc[];
  onToggle: (docId: string) => void;
  onRemove: (docId: string) => void;
}

export default function DocumentListPanel({
  selectedDocs,
  onToggle,
  onRemove,
}: DocumentListPanelProps) {
  const [collapsed, setCollapsed] = useState(false);

  if (!selectedDocs || selectedDocs.length === 0) return null;

  const activeCount = selectedDocs.filter((d) => d.active !== false).length;

  return (
    <div
      className="border-border absolute top-3 left-3 z-30 overflow-hidden rounded-xl border bg-white shadow-lg"
      style={{ minWidth: 180, maxWidth: 220 }}
    >
      {/* Header */}
      <button
        onClick={() => setCollapsed(!collapsed)}
        className="border-border flex w-full items-center justify-between gap-2 border-b bg-gray-50 px-3 py-2 transition-colors hover:bg-gray-100"
      >
        <span className="text-text-secondary text-xs font-semibold">
          {activeCount}/{selectedDocs.length} tài liệu đang dùng
        </span>
        {collapsed ? (
          <FiChevronDown size={12} className="text-text-muted shrink-0" />
        ) : (
          <FiChevronUp size={12} className="text-text-muted shrink-0" />
        )}
      </button>

      {/* Document list */}
      {!collapsed && (
        <ul className="py-1">
          {selectedDocs.map((doc) => {
            const isActive = doc.active !== false;
            return (
              <li
                key={doc.id}
                className="group flex items-center gap-2 px-3 py-1.5 hover:bg-gray-50"
              >
                {/* Checkbox — toggles active */}
                <button
                  type="button"
                  onClick={() => onToggle?.(doc.id)}
                  className={`flex h-4 w-4 shrink-0 items-center justify-center rounded-md border transition-colors ${
                    isActive
                      ? 'bg-primary border-primary text-white'
                      : 'border-gray-300 bg-white hover:border-gray-400'
                  }`}
                  title={isActive ? `Bỏ dùng ${doc.filename}` : `Dùng lại ${doc.filename}`}
                  aria-checked={isActive}
                  role="checkbox"
                >
                  {isActive && <FiCheck size={10} strokeWidth={3} />}
                </button>

                {/* Filename — dimmed when inactive */}
                <span
                  className={`flex-1 truncate text-xs ${
                    isActive ? 'text-text-primary' : 'text-text-muted line-through'
                  }`}
                  title={doc.filename}
                >
                  {doc.filename}
                </span>

                {/* Remove — gray X on right */}
                <button
                  type="button"
                  onClick={() => onRemove?.(doc.id)}
                  className="shrink-0 rounded p-0.5 text-gray-300 opacity-0 transition-all group-hover:opacity-100 hover:bg-red-50 hover:text-red-500"
                  title={`Xóa ${doc.filename} khỏi danh sách`}
                  aria-label={`Remove ${doc.filename}`}
                >
                  <FiX size={12} />
                </button>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
