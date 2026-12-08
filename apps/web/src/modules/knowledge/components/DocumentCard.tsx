import { FiAlignLeft, FiTrash2 } from 'react-icons/fi';
import DocumentStatusBadge from './DocumentStatusBadge';
import { TableRow, TableCell } from '@/components/ui/table';
import { Checkbox } from '@/components/ui/checkbox';
import KebabMenu from './KebabMenu';
import type { DocumentItem } from '@mera/types';

interface DocumentCardProps {
  document: DocumentItem;
  selected: boolean;
  onToggleSelect: () => void;
  onView: (doc: DocumentItem) => void;
  onDelete: (id: string) => void;
  onViewOcr: (doc: DocumentItem) => void;
}

export default function DocumentCard({
  document,
  selected,
  onToggleSelect,
  onView,
  onDelete,
  onViewOcr,
}: DocumentCardProps) {
  const date = document.createdAt
    ? new Date(document.createdAt).toLocaleDateString('en-US', {
        month: '2-digit',
        day: '2-digit',
        year: 'numeric',
      })
    : '—';

  return (
    <TableRow onClick={() => onView(document)} className="cursor-pointer hover:bg-gray-50">
      <TableCell className="w-10 py-3 pl-3">
        <div className="flex items-center justify-center">
          <Checkbox
            checked={!!selected}
            onCheckedChange={() => onToggleSelect()}
            onClick={(e) => e.stopPropagation()}
          />
        </div>
      </TableCell>
      <TableCell className="px-2 py-3">
        <div className="flex items-center gap-3">
          <span className="max-w-xs truncate text-sm font-medium" title={document.filename}>
            {document.filename}
          </span>
        </div>
      </TableCell>
      <TableCell className="px-2 py-3">
        <DocumentStatusBadge status={document.embeddingStatus} />
      </TableCell>
      <TableCell className="text-text-primary px-2 py-3 text-sm">{date}</TableCell>
      <TableCell className="w-24 py-3 pr-2 text-right">
        <KebabMenu
          title="Document actions"
          actions={[
            ...(document.isScanned && document.ocrStatus === 'completed'
              ? [
                  {
                    id: 'view-ocr',
                    label: 'View OCR',
                    icon: <FiAlignLeft size={15} />,
                    onClick: () => onViewOcr(document),
                  },
                ]
              : []),
            {
              id: 'delete',
              label: 'Delete',
              icon: <FiTrash2 size={15} />,
              danger: true,
              onClick: () => onDelete(document.id),
            },
          ]}
        />
      </TableCell>
    </TableRow>
  );
}
