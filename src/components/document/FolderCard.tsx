import { FiFolder, FiEdit2, FiTrash2 } from 'react-icons/fi';
import { TableRow, TableCell } from '@/components/ui/table';
import KebabMenu from './KebabMenu';
import type { Folder } from '../../types/folder';

function formatDate(dateStr?: string | null): string {
  if (!dateStr) return '—';
  return new Date(dateStr).toLocaleDateString('en-US', {
    month: '2-digit',
    day: '2-digit',
    year: 'numeric',
  });
}

interface FolderCardProps {
  folder: Folder;
  onOpen: () => void;
  onRename: () => void;
  onDelete: () => void;
}

export default function FolderCard({ folder, onOpen, onRename, onDelete }: FolderCardProps) {
  return (
    <TableRow onClick={onOpen} className="cursor-pointer hover:bg-gray-50">
      <TableCell className="w-10 py-3 pl-3">
        <div className="flex items-center justify-center">
          <FiFolder size={16} className="text-primary" />
        </div>
      </TableCell>
      <TableCell className="px-2 py-3">
        <div className="flex items-center gap-2">
          <span className="max-w-xs truncate text-sm font-medium" title={folder.name}>
            {folder.name}
          </span>
        </div>
      </TableCell>
      <TableCell className="text-text-primary px-2 py-3 text-sm"></TableCell>
      <TableCell className="text-text-primary px-2 py-3 text-sm">
        {formatDate(folder.createdAt)}
      </TableCell>
      <TableCell className="w-24 py-3 pr-2 text-right">
        <KebabMenu
          title="Folder actions"
          actions={[
            {
              id: 'rename',
              label: 'Rename',
              icon: <FiEdit2 size={12} />,
              onClick: onRename,
            },
            {
              id: 'delete',
              label: 'Delete',
              icon: <FiTrash2 size={12} />,
              danger: true,
              onClick: onDelete,
            },
          ]}
        />
      </TableCell>
    </TableRow>
  );
}
