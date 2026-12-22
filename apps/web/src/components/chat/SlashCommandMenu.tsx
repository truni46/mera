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
      className={`absolute ${posClass} animate-fade-in left-0 z-50 w-64 overflow-hidden rounded-xl border border-gray-200 bg-white shadow-lg ${className}`}
    >
      <div ref={listRef} className="dropdown-scroll overflow-y-auto p-1" style={{ maxHeight }}>
        {items.map((item, index) => {
          const isActive = index === selectedIndex;

          if (renderItem) {
            return renderItem({ item, index, isActive, onSelect, onHover });
          }

          return (
            <button
              type="button"
              key={item.id ?? index}
              data-active={isActive}
              onClick={() => onSelect?.(item, index)}
              onMouseEnter={() => onHover?.(index)}
              className={`flex w-full items-center justify-between gap-3 rounded-lg px-2.5 py-2 text-left transition-colors hover:bg-gray-100 ${
                isActive ? 'bg-gray-100' : ''
              }`}
            >
              <span className="min-w-0">
                {item.label && (
                  <div className="text-text-primary truncate text-sm font-medium">{item.label}</div>
                )}
                {item.description && (
                  <div className="text-text-muted truncate text-xs leading-tight">
                    {item.description}
                  </div>
                )}
              </span>
            </button>
          );
        })}
      </div>
    </div>
  );
}
