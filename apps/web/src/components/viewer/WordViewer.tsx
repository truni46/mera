import {
  useState,
  useEffect,
  useRef,
  useCallback,
  Component,
  type ReactNode,
  type KeyboardEvent,
} from 'react';
import { renderAsync } from 'docx-preview';
import { useDelayedSpinner } from '../../hooks/useDelayedSpinner';

interface WordViewerErrorBoundaryState {
  hasError: boolean;
  error: Error | null;
}

class WordViewerErrorBoundary extends Component<
  { children: ReactNode },
  WordViewerErrorBoundaryState
> {
  state: WordViewerErrorBoundaryState = { hasError: false, error: null };

  static getDerivedStateFromError(error: Error): WordViewerErrorBoundaryState {
    return { hasError: true, error };
  }

  render() {
    if (this.state.hasError) {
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
            Could not render Word document.
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}

interface WordViewerProps {
  fileUrl: string;
  initialPage?: number;
  scale?: number;
  onScaleChange?: (scale: number) => void;
}

function WordViewerInner({
  fileUrl,
  initialPage = 1,
  scale = 1.0,
  onScaleChange,
}: WordViewerProps) {
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [numPages, setNumPages] = useState<number | null>(null);
  const [visiblePage, setVisiblePage] = useState(initialPage);
  const [pageInput, setPageInput] = useState('');

  const containerRef = useRef<HTMLDivElement>(null);
  const wrapperRef = useRef<HTMLDivElement>(null);
  const scrollRef = useRef<HTMLDivElement>(null);
  const observerRef = useRef<IntersectionObserver | null>(null);

  const showSpinner = useDelayedSpinner(loading && !error);

  const scrollToPage = useCallback((pageNum: number) => {
    const el = document.getElementById(`docx-page-${pageNum}`);
    if (el) el.scrollIntoView({ behavior: 'auto', block: 'start' });
  }, []);

  // Render docx into container
  useEffect(() => {
    if (!fileUrl || !containerRef.current) return;
    let cancelled = false;

    setLoading(true);
    setError(null);
    setNumPages(null);
    containerRef.current.innerHTML = '';

    (async () => {
      try {
        const res = await fetch(fileUrl);
        if (!res.ok) throw new Error(`Fetch failed: ${res.status}`);
        const buf = await res.arrayBuffer();
        if (cancelled || !containerRef.current) return;
        if (!buf || buf.byteLength === 0) throw new Error('Empty file');
        await renderAsync(buf, containerRef.current, undefined, {
          inWrapper: true,
          breakPages: true,
          ignoreLastRenderedPageBreak: false,
          useBase64URL: true,
          className: 'docx',
        });
        if (cancelled || !containerRef.current) return;
        const sections = containerRef.current.querySelectorAll('section.docx');
        sections.forEach((sec, idx) => {
          sec.id = `docx-page-${idx + 1}`;
        });
        setNumPages(sections.length || 1);
        setLoading(false);
        setTimeout(() => scrollToPage(initialPage), 100);
      } catch (err) {
        if (cancelled) return;
        console.error('WordViewer render failed:', err);
        setError('Could not render Word document.');
        setLoading(false);
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [fileUrl, initialPage, scrollToPage]);

  // Apply zoom
  useEffect(() => {
    const wrap = wrapperRef.current;
    if (!wrap) return;
    wrap.style.transform = `scale(${scale})`;
    wrap.style.transformOrigin = 'top center';
    wrap.style.transition = 'transform 0.1s';
  }, [scale, numPages]);

  // Ctrl+wheel zoom
  useEffect(() => {
    const container = scrollRef.current;
    if (!container || !onScaleChange) return;
    const handler = (e: WheelEvent) => {
      if (!e.ctrlKey) return;
      e.preventDefault();
      const delta = e.deltaY > 0 ? -0.1 : 0.1;
      const next = parseFloat((scale + delta).toFixed(1));
      const clamped = Math.min(3.0, Math.max(0.2, next));
      onScaleChange(clamped);
    };
    container.addEventListener('wheel', handler, { passive: false });
    return () => container.removeEventListener('wheel', handler);
  }, [scale, onScaleChange]);

  // Observe visible page
  useEffect(() => {
    if (!numPages || !scrollRef.current) return;
    if (observerRef.current) observerRef.current.disconnect();

    const obs = new IntersectionObserver(
      (entries) => {
        let latest: number | null = null;
        entries.forEach((e) => {
          if (e.isIntersecting) {
            const p = parseInt(e.target.id.replace('docx-page-', ''), 10);
            if (!isNaN(p)) latest = p;
          }
        });
        if (latest !== null) setVisiblePage(latest);
      },
      { root: scrollRef.current, rootMargin: '-45% 0px -45% 0px', threshold: 0 },
    );
    observerRef.current = obs;

    setTimeout(() => {
      for (let i = 1; i <= numPages; i++) {
        const el = document.getElementById(`docx-page-${i}`);
        if (el) obs.observe(el);
      }
    }, 100);

    return () => obs.disconnect();
  }, [numPages]);

  useEffect(() => {
    setPageInput(visiblePage.toString());
  }, [visiblePage]);

  const handlePageSubmit = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Enter') {
      const p = parseInt(pageInput, 10);
      if (!isNaN(p) && p >= 1 && numPages !== null && p <= numPages) {
        scrollToPage(p);
      } else {
        setPageInput(visiblePage.toString());
      }
    }
  };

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

  return (
    <div className="relative flex h-full w-full flex-col overflow-hidden bg-gray-200">
      <div
        ref={scrollRef}
        className="custom-scrollbar flex w-full flex-1 flex-col items-center overflow-auto p-4"
      >
        {loading && showSpinner && (
          <div className="absolute inset-0 z-20 flex flex-col items-center justify-center gap-3 bg-gray-100/40">
            <div className="border-primary h-8 w-8 animate-spin rounded-full border-[3px] border-t-transparent" />
            <p className="text-sm font-medium text-gray-500">Loading document...</p>
          </div>
        )}
        <div ref={wrapperRef} className="docx-zoom-wrapper">
          <div ref={containerRef} />
        </div>
      </div>

      {numPages !== null && numPages > 0 && (
        <div
          className="absolute bottom-6 left-1/2 z-10 flex -translate-x-1/2 items-center overflow-hidden border border-gray-700 bg-gray-800/80 pl-3 text-sm font-medium text-white shadow-md backdrop-blur-sm transition-opacity"
          style={{ borderRadius: '20px' }}
        >
          <span className="mr-2 text-xs tracking-wider text-gray-300 uppercase">Page</span>
          <input
            type="text"
            value={pageInput}
            onChange={(e) => setPageInput(e.target.value)}
            onKeyDown={handlePageSubmit}
            onBlur={() => setPageInput(visiblePage.toString())}
            className="w-8 border-none bg-transparent py-1.5 text-center font-semibold transition-colors focus:bg-gray-700/50 focus:outline-none"
            title="Type page number and press Enter"
          />
          <span className="mx-1 text-gray-400">/</span>
          <span className="py-1.5 pr-4">{numPages}</span>
        </div>
      )}
    </div>
  );
}

export default function WordViewer(props: WordViewerProps) {
  return (
    <WordViewerErrorBoundary>
      <WordViewerInner {...props} />
    </WordViewerErrorBoundary>
  );
}
