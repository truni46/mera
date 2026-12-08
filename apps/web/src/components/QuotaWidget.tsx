import { useState, useRef, useEffect } from 'react';
import type { QuotaStatus } from '../types';

function formatTokens(n: number): string {
  if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(1)}M`;
  if (n >= 1_000) return `${(n / 1_000).toFixed(0)}k`;
  return String(n);
}

function formatTime(seconds: number): string {
  if (seconds <= 0) return '0m';
  const h = Math.floor(seconds / 3600);
  const m = Math.floor((seconds % 3600) / 60);
  if (h > 0) return `${h}h ${m}m`;
  return `${m}m`;
}

function getColor(percent: number): { bg: string; text: string; ring: string } {
  if (percent >= 0.9) return { bg: 'bg-red-500', text: 'text-red-600', ring: 'ring-red-400' };
  if (percent >= 0.7)
    return { bg: 'bg-yellow-500', text: 'text-yellow-600', ring: 'ring-yellow-400' };
  return { bg: 'bg-green-500', text: 'text-green-600', ring: 'ring-green-400' };
}

interface ProgressBarProps {
  label: string;
  used: number;
  limit: number;
  percent: number;
  extra?: string;
}

function ProgressBar({ label, used, limit, percent, extra }: ProgressBarProps) {
  const color = getColor(percent);
  return (
    <div className="mb-3 last:mb-0">
      <div className="mb-1 flex justify-between text-xs">
        <span className="text-text-primary font-medium">{label}</span>
        <span className={`font-semibold ${color.text}`}>
          {formatTokens(used)} / {formatTokens(limit)}
        </span>
      </div>
      <div className="bg-muted h-2 w-full overflow-hidden rounded-full">
        <div
          className={`h-full rounded-full transition-all duration-500 ${color.bg}`}
          style={{ width: `${Math.min(percent * 100, 100)}%` }}
        />
      </div>
      {extra && <div className="text-text-muted mt-0.5 text-[10px]">{extra}</div>}
    </div>
  );
}

interface QuotaWidgetProps {
  quota: QuotaStatus | null;
  warning?: boolean;
  inline?: boolean;
}

export default function QuotaWidget({ quota, warning, inline = false }: QuotaWidgetProps) {
  const [expanded, setExpanded] = useState(false);
  const panelRef = useRef<HTMLDivElement>(null);
  const buttonRef = useRef<HTMLButtonElement>(null);
  const [panelPos, setPanelPos] = useState({ bottom: 0, left: 0 });

  useEffect(() => {
    if (warning && quota) setExpanded(true);
  }, [warning, quota]);

  useEffect(() => {
    const handleClickOutside = (e: MouseEvent) => {
      if (
        panelRef.current &&
        !panelRef.current.contains(e.target as Node) &&
        buttonRef.current &&
        !buttonRef.current.contains(e.target as Node)
      ) {
        setExpanded(false);
      }
    };
    if (expanded) document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, [expanded]);

  const toggleInline = () => {
    if (!expanded && buttonRef.current) {
      const rect = buttonRef.current.getBoundingClientRect();
      setPanelPos({
        bottom: window.innerHeight - rect.top + 8,
        left: Math.min(rect.left, window.innerWidth - 296),
      });
    }
    setExpanded((e) => !e);
  };

  if (!quota) return null;

  const maxPercent = Math.max(quota.session?.percent || 0, quota.weekly?.percent || 0);
  const color = getColor(maxPercent);
  const isBlocked = !quota.allowed;
  const remainingPercent = 1 - maxPercent;
  const ringColor = remainingPercent <= 0.2 ? '#f97316' : '#16a34a';
  const r = 11;
  const circumference = 2 * Math.PI * r;
  const remainingDash = circumference * Math.max(remainingPercent, 0);

  const expandedPanel = expanded && (
    <div className="border-border animate-in fade-in absolute right-0 bottom-full z-50 mb-6 w-72 rounded-xl border bg-white p-4 shadow-xl duration-200">
      <div className="mb-3 flex items-center justify-between">
        <h4 className="text-text-primary text-sm font-semibold">Token Usage</h4>
        {isBlocked && (
          <span className="rounded-full bg-red-50 px-2 py-0.5 text-[10px] font-bold text-red-600">
            QUOTA EXCEEDED
          </span>
        )}
      </div>
      <ProgressBar
        label="Session"
        used={quota.session?.used || 0}
        limit={quota.session?.limit || 1}
        percent={quota.session?.percent || 0}
        extra={`${formatTime(quota.session?.remainingSeconds || 0)} remaining`}
      />
      <ProgressBar
        label="Weekly"
        used={quota.weekly?.used || 0}
        limit={quota.weekly?.limit || 1}
        percent={quota.weekly?.percent || 0}
        extra={`Resets ${quota.weekly?.resetDay || 'Mon'}`}
      />
    </div>
  );

  if (inline) {
    return (
      <div className="shrink-0">
        {expanded && (
          <div
            ref={panelRef}
            className="border-border animate-in fade-in fixed z-200 w-72 rounded-xl border bg-white p-4 shadow-xl duration-200"
            style={{ bottom: panelPos.bottom, left: panelPos.left }}
          >
            <div className="mb-3 flex items-center justify-between">
              <h4 className="text-text-primary text-sm font-semibold">Token Usage</h4>
              {isBlocked && (
                <span className="rounded-full bg-red-50 px-2 py-0.5 text-[10px] font-bold text-red-600">
                  QUOTA EXCEEDED
                </span>
              )}
            </div>
            <ProgressBar
              label="Session"
              used={quota.session?.used || 0}
              limit={quota.session?.limit || 1}
              percent={quota.session?.percent || 0}
              extra={`${formatTime(quota.session?.remainingSeconds || 0)} remaining`}
            />
            <ProgressBar
              label="Weekly"
              used={quota.weekly?.used || 0}
              limit={quota.weekly?.limit || 1}
              percent={quota.weekly?.percent || 0}
              extra={`Resets ${quota.weekly?.resetDay || 'Mon'}`}
            />
          </div>
        )}
        <button
          ref={buttonRef}
          onClick={toggleInline}
          title="Token quota"
          className={`relative flex h-7 w-7 items-center justify-center ${warning ? 'animate-pulse' : ''}`}
        >
          <svg className="absolute inset-0 h-full w-full" viewBox="0 0 28 28">
            <circle cx="14" cy="14" r={r} fill="none" stroke="#e5e7eb" strokeWidth="2.5" />
            <circle
              cx="14"
              cy="14"
              r={r}
              fill="none"
              stroke={ringColor}
              strokeWidth="2.5"
              strokeDasharray={`${remainingDash} ${circumference}`}
              strokeLinecap="round"
              transform="rotate(-90 14 14)"
            />
          </svg>
          <svg className="relative h-3 w-3" fill="none" stroke={ringColor} viewBox="0 0 24 24">
            <path
              strokeLinecap="round"
              strokeLinejoin="round"
              strokeWidth={2}
              d="M13 10V3L4 14h7v7l9-11h-7z"
            />
          </svg>
        </button>
      </div>
    );
  }

  return (
    <div className="fixed right-6 bottom-24 z-50" ref={panelRef}>
      {expandedPanel}
      <button
        onClick={() => setExpanded(!expanded)}
        className={`ml-auto flex h-10 w-10 items-center justify-center rounded-full border-2 border-white shadow-lg transition-all duration-300 ${color.bg} ${warning ? 'animate-pulse' : ''} hover:scale-110`}
        title="Token quota"
      >
        <svg className="h-5 w-5 text-white" fill="none" stroke="currentColor" viewBox="0 0 24 24">
          <path
            strokeLinecap="round"
            strokeLinejoin="round"
            strokeWidth={2}
            d="M13 10V3L4 14h7v7l9-11h-7z"
          />
        </svg>
      </button>
    </div>
  );
}
