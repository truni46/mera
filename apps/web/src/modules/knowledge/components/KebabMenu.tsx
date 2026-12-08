import type { ReactNode } from 'react';
import { MoreVertical } from 'lucide-react';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';

export interface KebabMenuAction {
  id: string;
  label: string;
  icon?: ReactNode;
  danger?: boolean;
  onClick: () => void;
}

interface KebabMenuProps {
  actions: KebabMenuAction[];
  title?: string;
  className?: string;
}

export default function KebabMenu({ actions, title = 'Actions', className = '' }: KebabMenuProps) {
  return (
    <div className={`inline-flex ${className}`} onClick={(e) => e.stopPropagation()}>
      <DropdownMenu>
        <DropdownMenuTrigger
          className="text-text-secondary hover:bg-accent hover:text-accent-foreground focus-visible:ring-ring/50 inline-flex size-7 items-center justify-center rounded-md transition-colors outline-none focus-visible:ring-3"
          title={title}
          aria-label={title}
        >
          <MoreVertical className="size-4" />
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end" className="w-40">
          {actions.map((action) => (
            <DropdownMenuItem
              key={action.id}
              variant={action.danger ? 'destructive' : 'default'}
              onSelect={() => action.onClick()}
            >
              {action.icon}
              {action.label}
            </DropdownMenuItem>
          ))}
        </DropdownMenuContent>
      </DropdownMenu>
    </div>
  );
}
