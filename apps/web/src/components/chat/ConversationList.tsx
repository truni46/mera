import { Trash2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import type { ConversationSummary } from '../../types';

interface ConversationListProps {
  conversations?: ConversationSummary[];
  activeId?: string | null;
  onSelect: (id: string) => void;
  onDelete: (id: string) => void;
  deletingId?: string | null;
}

export default function ConversationList({
  conversations = [],
  activeId,
  onSelect,
  onDelete,
  deletingId,
}: ConversationListProps) {
  return (
    <div className="space-y-1 px-3">
      {conversations.map((conv) => (
        <div
          key={conv.id}
          className={`group relative flex cursor-pointer items-center justify-between rounded-lg px-2 py-2 transition-all duration-300 ease-in-out ${
            activeId === conv.id ? 'bg-bg-tertiary' : 'hover:bg-bg-tertiary'
          } ${deletingId === conv.id ? 'mb-0 h-0 -translate-x-full overflow-hidden py-0 opacity-0' : ''}`}
          onClick={() => onSelect(conv.id)}
        >
          <div className="flex min-w-0 flex-1 items-center space-x-2">
            <span
              className="text-text-primary truncate text-sm"
              title={conv.title || 'New conversation'}
            >
              {conv.title || 'New conversation'}
            </span>
          </div>

          <Button
            type="button"
            variant="ghost"
            size="icon-xs"
            aria-label="Delete conversation"
            title="Delete conversation"
            onClick={(e) => {
              e.stopPropagation();
              onDelete(conv.id);
            }}
            className="hover:bg-page hover:text-destructive shrink-0 opacity-0 group-hover:opacity-100"
          >
            <Trash2 />
          </Button>
        </div>
      ))}

      {conversations.length === 0 && (
        <div className="text-text-muted py-8 text-center text-sm">No conversations yet</div>
      )}
    </div>
  );
}
