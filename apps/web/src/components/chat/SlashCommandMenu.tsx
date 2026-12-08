import { useRef, useEffect, type ReactNode } from 'react';

interface SlashCommandItem {
  id?: string | number;
  label?: string;
  description?: string;
  [key: string]: unknown;
}

interface RenderItemArgs<T extends SlashCommandItem> {
  item: T;
  index: number;
  isActive: boolean;
  onSelect?: (item: T, index: number) => void;
  onHover?: (index: number) => void;
}

interface SlashCommandMenuProps<T extends SlashCommandItem> {
  items?: T[];
  selectedIndex?: number;
  onSelect?: (item: T, index: number) => void;
  onHover?: (index: number) => void;
  visible?: boolean;
  position?: 'top' | 'bottom';
  className?: string;
  maxHeight?: number;
  renderItem?: (args: RenderItemArgs<T>) => ReactNode;
}

export default function SlashCommandMenu<T extends SlashCommandItem>({
  items = [],
  selectedIndex = 0,
  onSelect,
  onHover,
  visible = false,
  position = 'top',
  className = '',
  maxHeight = 195,
  renderItem,
}: SlashCommandMenuProps<T>) {
  const listRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!visible || !listRef.current) return;
    const active = listRef.current.querySelector('[data-active="true"]');
    if (active) {
      active.scrollIntoView({ block: 'nearest' });
    }
  }, [selectedIndex, visible]);

  if (!visible || items.length === 0) return null;

  const posClass = position === 'top' ? 'bottom-full mb-2' : 'top-full mt-2';

  return (
    <div
      className={`absolute ${posClass} border-border animate-fade-in left-0 z-50 w-48 overflow-hidden rounded-lg border bg-white shadow-xl ${className}`}
    >
      <div ref={listRef} className="dropdown-scroll overflow-y-auto p-1.5" style={{ maxHeight }}>
        {items.map((item, index) => {
          const isActive = index === selectedIndex;

          if (renderItem) {
            return renderItem({ item, index, isActive, onSelect, onHover });
          }

          return (
            <button
              key={item.id ?? index}
              data-active={isActive}
              onClick={() => onSelect?.(item, index)}
              onMouseEnter={() => onHover?.(index)}
              className={`w-full rounded-md px-2.5 py-1.5 text-left transition-colors ${
                isActive ? 'bg-teal-900/10' : 'hover:bg-gray-50'
              }`}
            >
              {item.label && (
                <div
                  className={`text-sm font-medium ${isActive ? 'text-teal-900' : 'text-text-primary'}`}
                >
                  {item.label}
                </div>
              )}
              {item.description && (
                <div className="text-text-muted truncate text-xs leading-tight">
                  {item.description}
                </div>
              )}
            </button>
          );
        })}
      </div>
    </div>
  );
}
