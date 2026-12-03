import { useEffect, useState, type JSX } from 'react';
import { ChevronDown } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';

const SIZE = 18;
const STROKE = 2;
const R = (SIZE - STROKE) / 2;
const CIRCUMFERENCE = 2 * Math.PI * R;
const GAP = CIRCUMFERENCE * 0.2;
const LINE_H = 24;

function PendingIcon() {
  return (
    <svg width={SIZE} height={SIZE} className="shrink-0">
      <circle
        cx={SIZE / 2}
        cy={SIZE / 2}
        r={R}
        fill="none"
        stroke="var(--color-border-dark, #d1d5db)"
        strokeWidth={STROKE}
      />
    </svg>
  );
}

function SpinnerIcon() {
  return (
    <svg width={SIZE} height={SIZE} className="shrink-0 animate-spin">
      <circle
        cx={SIZE / 2}
        cy={SIZE / 2}
        r={R}
        fill="none"
        stroke="#16a34a"
        strokeWidth={STROKE}
        strokeDasharray={`${CIRCUMFERENCE - GAP} ${GAP}`}
        strokeLinecap="round"
      />
    </svg>
  );
}

function CompletedIcon() {
  return (
    <svg width={SIZE} height={SIZE} className="animate-scale-check shrink-0">
      <circle cx={SIZE / 2} cy={SIZE / 2} r={R} fill="#16a34a" />
      <path
        d="M6 9.5L8.5 12L12.5 7"
        fill="none"
        stroke="white"
        strokeWidth={1.8}
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

function FailedIcon() {
  return (
    <svg width={SIZE} height={SIZE} className="shrink-0">
      <circle cx={SIZE / 2} cy={SIZE / 2} r={R} fill="#ef4444" />
      <path
        d="M6.5 6.5L11.5 11.5M11.5 6.5L6.5 11.5"
        fill="none"
        stroke="white"
        strokeWidth={1.8}
        strokeLinecap="round"
      />
    </svg>
  );
}

type StepStatus = 'pending' | 'processing' | 'completed' | 'failed';

export interface AgentStep {
  id: string;
  label: string;
  status: StepStatus;
  isSubstep?: boolean;
}

const iconMap: Record<StepStatus, () => JSX.Element> = {
  pending: PendingIcon,
  processing: SpinnerIcon,
  completed: CompletedIcon,
  failed: FailedIcon,
};

const textClassMap: Record<StepStatus, string> = {
  pending: 'text-muted-foreground',
  processing: 'text-foreground font-medium',
  completed: 'text-foreground',
  failed: 'text-destructive',
};

interface AgentTaskListProps {
  steps: AgentStep[];
  agentName: string;
}

export default function AgentTaskList({ steps, agentName }: AgentTaskListProps) {
  const [collapsed, setCollapsed] = useState(false);

  const allDone =
    steps.length > 0 && steps.every((s) => s.status === 'completed' || s.status === 'failed');

  useEffect(() => {
    if (allDone) {
      const timer = setTimeout(() => setCollapsed(true), 1000);
      return () => clearTimeout(timer);
    }
    setCollapsed(false);
  }, [allDone]);

  const completedCount = steps.filter((s) => s.status === 'completed').length;
  const failedCount = steps.filter((s) => s.status === 'failed').length;

  return (
    <div className="mb-4 w-full">
      <Card className="w-full gap-0 py-3 shadow-sm">
        <CardContent className="px-4">
          <Button
            type="button"
            variant="ghost"
            onClick={() => allDone && setCollapsed(!collapsed)}
            className={`h-auto w-full justify-between px-0 text-sm font-normal hover:bg-transparent ${
              allDone ? 'cursor-pointer' : 'cursor-default'
            }`}
          >
            <span className="text-muted-foreground font-medium">
              {allDone ? (
                <>
                  <span className="text-primary font-semibold">{agentName}</span>
                  {' — '}
                  {completedCount} task{completedCount !== 1 ? 's' : ''} completed
                  {failedCount > 0 && `, ${failedCount} failed`}
                </>
              ) : (
                <>
                  Calling <span className="text-primary font-semibold">{agentName}</span>...
                </>
              )}
            </span>
            {allDone && (
              <ChevronDown
                className={`text-muted-foreground ml-2 shrink-0 transition-transform ${
                  collapsed ? '' : 'rotate-180'
                }`}
              />
            )}
          </Button>

          {!collapsed && (
            <div className="mt-3">
              {steps.map((step, index) => {
                const Icon = iconMap[step.status] || iconMap.pending;
                const textClass = textClassMap[step.status] || textClassMap.pending;
                const isLast = index === steps.length - 1;
                const lineFilled = step.status === 'completed' || step.status === 'failed';

                return (
                  <div
                    key={step.id}
                    className={`animate-slide-up flex ${step.isSubstep ? 'ml-6' : ''}`}
                    style={{ animationDelay: `${index * 80}ms`, animationFillMode: 'both' }}
                  >
                    <div className="flex flex-col items-center" style={{ width: SIZE }}>
                      <Icon />
                      {!isLast && (
                        <div
                          className="relative overflow-hidden rounded-full"
                          style={{
                            width: 2,
                            height: LINE_H,
                            backgroundColor: 'var(--color-border, #e5e7eb)',
                          }}
                        >
                          <div
                            className="absolute inset-x-0 top-0 rounded-full"
                            style={{
                              width: '100%',
                              height: lineFilled ? '100%' : '0%',
                              backgroundColor: '#16a34a',
                              transition: 'height 0.5s ease-out',
                            }}
                          />
                        </div>
                      )}
                    </div>
                    <span
                      className={`ml-3 text-sm ${textClass}`}
                      style={{ lineHeight: `${SIZE}px` }}
                    >
                      {step.label}
                    </span>
                  </div>
                );
              })}
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
