import type { LucideIcon } from 'lucide-react';
import { ArrowRight, AudioLines, FileText, Image, Type, Video } from 'lucide-react';
import type { ReactNode } from 'react';
import type { ModelModality, ModelPriceSummary } from '@mera/types';
import { cn } from 'cn';
import ProviderIcon from '../ProviderIcon';
import { HoverCard, HoverCardContent, HoverCardTrigger } from '@/components/ui/hover-card';
import type { ChatModelOption } from '../../types';

const MODALITY_STYLES: Record<
  ModelModality,
  { className: string; icon: LucideIcon; label: string }
> = {
  audio: { className: 'bg-amber-50 text-amber-600', icon: AudioLines, label: 'Audio' },
  file: { className: 'bg-slate-100 text-slate-600', icon: FileText, label: 'File' },
  image: { className: 'bg-green-50 text-green-600', icon: Image, label: 'Image' },
  text: { className: 'bg-blue-50 text-blue-600', icon: Type, label: 'Text' },
  video: { className: 'bg-rose-50 text-rose-600', icon: Video, label: 'Video' },
};

const hasDetails = (model: ChatModelOption): boolean =>
  model.modalities !== undefined ||
  model.pricing !== undefined ||
  model.contextWindowTokens !== undefined ||
  model.maxOutput !== undefined ||
  model.releasedAt !== undefined;

const money = (rate: number, currency: ModelPriceSummary['currency']): string =>
  `${currency === 'CNY' ? '¥' : '$'}${rate.toLocaleString('en-US', { maximumFractionDigits: 3 })}`;

const inOutPrice = (pricing: ModelPriceSummary): string => {
  if (pricing.input !== undefined && pricing.output !== undefined) {
    return `${money(pricing.input, pricing.currency)} / ${money(pricing.output, pricing.currency)}`;
  }
  const only = pricing.input ?? pricing.output;
  return only === undefined ? '—' : money(only, pricing.currency);
};

const formatTokens = (tokens: number): string =>
  tokens >= 1_000_000 ? `${(tokens / 1_000_000).toFixed(1)}M` : `${Math.round(tokens / 1_000)}K`;

const formatDate = (iso: string): string => {
  // models.dev can publish a month-only release date (`2026-11`).
  if (/^\d{4}-\d{2}$/.test(iso)) {
    const date = new Date(`${iso}-01T00:00:00Z`);
    if (Number.isNaN(date.getTime())) return iso;

    return new Intl.DateTimeFormat('en-US', {
      month: 'short',
      timeZone: 'UTC',
      year: 'numeric',
    }).format(date);
  }

  const date = new Date(`${iso}T00:00:00Z`);
  if (Number.isNaN(date.getTime())) return iso;

  return new Intl.DateTimeFormat('en-US', {
    day: 'numeric',
    month: 'short',
    timeZone: 'UTC',
    year: 'numeric',
  }).format(date);
};

function ModalityChip({ modality }: { modality: ModelModality }) {
  const style = MODALITY_STYLES[modality];
  const Icon = style.icon;

  return (
    <span
      title={style.label}
      className={cn('inline-flex size-6 items-center justify-center rounded-md', style.className)}
    >
      <Icon className="size-3.5" />
    </span>
  );
}

function DetailCell({
  children,
  className,
  label,
}: {
  children: ReactNode;
  className?: string;
  label: string;
}) {
  return (
    <div className={cn('border-border bg-muted/30 rounded-lg border p-2.5', className)}>
      <p className="text-text-muted mb-1 text-[11px] font-medium">{label}</p>
      {children}
    </div>
  );
}

function ModelDetails({ model }: { model: ChatModelOption }) {
  const pricing = model.pricing;

  return (
    <div className="grid grid-cols-2 gap-2">
      {model.modalities !== undefined && (
        <DetailCell className="col-span-2" label="Modalities">
          <div className="flex flex-wrap items-center gap-1.5">
            <div className="flex flex-wrap gap-1">
              {model.modalities.input.map((modality) => (
                <ModalityChip key={`in-${modality}`} modality={modality} />
              ))}
            </div>
            <ArrowRight className="text-text-muted size-3.5 shrink-0" />
            <div className="flex flex-wrap gap-1">
              {model.modalities.output.map((modality) => (
                <ModalityChip key={`out-${modality}`} modality={modality} />
              ))}
            </div>
          </div>
        </DetailCell>
      )}

      {pricing !== undefined && (
        <DetailCell label="In / out price">
          <p className="text-text-primary text-sm font-medium">
            {inOutPrice(pricing)} <span className="text-text-muted text-xs">per 1M</span>
          </p>
          {pricing.cachedInput !== undefined && (
            <p className="text-text-muted mt-0.5 text-[11px]">
              Cached {money(pricing.cachedInput, pricing.currency)} / 1M
            </p>
          )}
        </DetailCell>
      )}

      {model.contextWindowTokens !== undefined && (
        <DetailCell label="Context">
          <p className="text-text-primary text-sm font-medium">
            {formatTokens(model.contextWindowTokens)}
          </p>
        </DetailCell>
      )}

      {model.maxOutput !== undefined && (
        <DetailCell label="Max output">
          <p className="text-text-primary text-sm font-medium">{formatTokens(model.maxOutput)}</p>
        </DetailCell>
      )}

      {model.releasedAt !== undefined && (
        <DetailCell label="Released">
          <p className="text-text-primary text-sm font-medium">{formatDate(model.releasedAt)}</p>
        </DetailCell>
      )}
    </div>
  );
}

interface ModelHoverCardProps {
  children: ReactNode;
  model: ChatModelOption;
}

/** Hover card for one composer model row; rows with no metadata still explain why. */
export default function ModelHoverCard({ children, model }: ModelHoverCardProps) {
  return (
    <HoverCard closeDelay={80} openDelay={150}>
      <HoverCardTrigger asChild>{children}</HoverCardTrigger>
      <HoverCardContent className="w-[340px] p-3" side="right" sideOffset={8}>
        <div className="mb-2 flex items-center gap-2">
          <ProviderIcon provider={model.provider} />
          <span className="text-text-primary truncate text-sm font-medium">{model.name}</span>
          <span className="text-text-muted ml-auto shrink-0 text-xs">{model.providerLabel}</span>
        </div>
        {hasDetails(model) ? (
          <ModelDetails model={model} />
        ) : (
          <p className="text-text-muted text-xs">
            No published metadata for this model. Add a static card or use a provider that publishes
            modalities and pricing.
          </p>
        )}
      </HoverCardContent>
    </HoverCard>
  );
}
