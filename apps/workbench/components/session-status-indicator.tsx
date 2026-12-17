import { AlertTriangle, Check, X } from 'lucide-react';
import { cn } from '@ax-harness/reference/lib/utils';
import type { Status, StatusKind } from '@/lib/session-status';

/*
 * The one status mark used by the sidebar, Home, tabs and terminal headers. Every kind
 * differs in shape as well as colour (a dot, a ring, a dashed circle, a check, a cross),
 * and the label is always present for assistive technology, and shown when asked for.
 *
 * Motion is CSS only (no per-frame React work) and only under `motion-safe`, so a person
 * who prefers reduced motion sees the same shapes standing still.
 */

const BOX = 'relative inline-grid size-3 shrink-0 place-items-center';

function Mark({ kind }: { kind: StatusKind }) {
  switch (kind) {
    case 'idle':
      return <span className="size-1.5 rounded-full bg-muted-foreground/60" />;
    case 'starting':
      return <span className="size-2 rounded-full bg-status-running motion-safe:animate-pulse" />;
    case 'running':
      return <span className="size-2.5 rounded-full border-2 border-status-running/30 border-t-status-running motion-safe:animate-spin" />;
    case 'process':
      return <span className="size-1.5 rounded-full bg-status-success" />;
    case 'waiting':
      return <span className="size-2 rotate-45 rounded-[1px] bg-status-waiting" />;
    case 'approval':
      return (
        <>
          <span className="absolute size-2.5 rounded-full bg-status-approval/40 motion-safe:animate-ping" />
          <span className="relative size-2 rounded-full bg-status-approval" />
        </>
      );
    case 'finished':
      // A response being ready is not success: green is kept for checks that passed.
      return <Check className="size-3 text-muted-foreground" strokeWidth={3} />;
    case 'failed':
      return <X className="size-3 text-status-error" strokeWidth={3} />;
    case 'disconnected':
      return <span className="size-2.5 rounded-full border border-dashed border-muted-foreground" />;
    case 'stopped':
      return <span className="size-2 rounded-[2px] bg-muted-foreground/50" />;
    case 'unknown':
      return <AlertTriangle className="size-3 text-muted-foreground" />;
  }
}

export function SessionStatusIndicator({
  status,
  showLabel = false,
  decorative = false,
  className,
  labelClassName,
}: {
  status: Status;
  /** Mark only, hidden from assistive technology: for places that already print the state's words. */
  decorative?: boolean;
  /** Show the words beside the mark; otherwise they are read by assistive technology only. */
  showLabel?: boolean;
  className?: string;
  labelClassName?: string;
}) {
  if (decorative) return <span aria-hidden data-status={status.kind} className={cn(BOX, className)}><Mark kind={status.kind} /></span>;
  return (
    <span data-status={status.kind} className={cn('inline-flex min-w-0 items-center gap-1.5', className)} title={showLabel ? undefined : status.label}>
      <span aria-hidden className={BOX}><Mark kind={status.kind} /></span>
      <span className={showLabel ? cn('truncate', labelClassName) : 'sr-only'}>{status.label}</span>
    </span>
  );
}
