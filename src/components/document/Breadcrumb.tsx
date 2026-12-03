import { useLayoutEffect, useRef, useState } from 'react';
import { FiChevronRight } from 'react-icons/fi';

export interface BreadcrumbItem {
  id: string | null;
  name: string;
}

interface BreadcrumbProps {
  items: BreadcrumbItem[];
  onNavigate: (id: string | null) => void;
}

const GAP = 4; // gap-1 = 0.25rem

export default function Breadcrumb({ items, onNavigate }: BreadcrumbProps) {
  const wrapperRef = useRef<HTMLDivElement>(null);
  const measureRef = useRef<HTMLDivElement>(null);
  const [start, setStart] = useState(0);

  useLayoutEffect(() => {
    const wrapper = wrapperRef.current;
    const measure = measureRef.current;
    if (!wrapper || !measure) return;

    const compute = () => {
      const containerW = wrapper.clientWidth;
      const n = items.length;
      if (n === 0) {
        setStart(0);
        return;
      }

      const segs = Array.from(measure.children) as HTMLElement[];
      const widths = segs.slice(0, n).map((el) => el.offsetWidth);
      const ellWidth = (segs[n] ? segs[n].offsetWidth : 40) + GAP;

      let full = widths.reduce((acc, w, i) => acc + (i > 0 ? GAP : 0) + w, 0);
      if (full <= containerW) {
        setStart(0);
        return;
      }

      for (let s = n - 1; s >= 0; s--) {
        let w = ellWidth;
        for (let i = s; i < n; i++) {
          w += (i > s ? GAP : 0) + widths[i];
        }
        if (w <= containerW) {
          setStart(s);
          return;
        }
      }
      setStart(n - 1);
    };

    compute();
    const ro = new ResizeObserver(compute);
    ro.observe(wrapper);
    window.addEventListener('resize', compute);
    return () => {
      ro.disconnect();
      window.removeEventListener('resize', compute);
    };
  }, [items]);

  if (items.length === 0) return null;

  const truncated = start > 0;

  return (
    <div ref={wrapperRef} className="max-w-full min-w-0">
      <nav className="text-md flex max-w-full min-w-0 items-center gap-1 overflow-hidden">
        {truncated && (
          <button
            onClick={() => onNavigate(null)}
            className="text-text-secondary hover:text-primary px-1 whitespace-nowrap transition-colors"
            title="Go to root"
          >
            ...
          </button>
        )}
        {items.map((item, index) => {
          if (index < start) return null;
          const isFirstShown = index === start;
          const isLast = index === items.length - 1;
          return (
            <div key={item.id ?? 'crumb-' + index} className="flex min-w-0 items-center gap-1">
              {(!isFirstShown || truncated) && (
                <FiChevronRight size={14} className="text-text-muted shrink-0" />
              )}
              {isLast ? (
                <span className="text-text-primary max-w-40 min-w-0 truncate font-semibold">
                  {item.name}
                </span>
              ) : (
                <button
                  onClick={() => onNavigate(item.id)}
                  className="text-text-secondary hover:text-text-primary max-w-40 truncate whitespace-nowrap transition-colors"
                >
                  {item.name}
                </button>
              )}
            </div>
          );
        })}
      </nav>

      <div
        ref={measureRef}
        aria-hidden
        className="text-md invisible absolute top-0 left-0 flex items-center gap-1 whitespace-nowrap"
      >
        {items.map((item, index) => (
          <span key={item.id ?? 'm-' + index} className="flex items-center gap-1">
            {index > 0 && <FiChevronRight size={14} className="shrink-0" />}
            <span className="max-w-40 truncate">{item.name}</span>
          </span>
        ))}
        <span className="px-1">...</span>
      </div>
    </div>
  );
}
