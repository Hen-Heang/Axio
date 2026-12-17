import Link from 'next/link';
import type { ReactNode } from 'react';
import { AlertTriangle, ChevronRight, Loader2 } from 'lucide-react';
import { cn } from '@ax-harness/reference/lib/utils';

/*
 * Axio's page primitives (docs/axio-design-system.md). One header bar, one body with a
 * width chosen by what the page is for, sections without card chrome, and the empty,
 * error and loading states every screen shares.
 */

export interface Crumb {
  href: string;
  label: string;
}

/**
 * The 52 px bar at the top of every screen: where you are, and at most a couple of
 * actions. It is not sticky, so it can never cover a focused control.
 */
export function PageHeader({ crumbs = [], current, actions, title }: { crumbs?: Crumb[]; current: ReactNode; actions?: ReactNode; title?: boolean }) {
  // A top-level screen names itself once, here, as its heading, instead of a bar plus a repeated H1.
  if (title) {
    return (
      <header className="flex min-h-header shrink-0 flex-wrap items-center gap-x-3 gap-y-2 border-b px-4 py-2 lg:px-8">
        <h1 className="min-w-0 flex-1 truncate text-section-title">{current}</h1>
        {actions ? <div className="flex shrink-0 flex-wrap items-center gap-1.5">{actions}</div> : null}
      </header>
    );
  }
  return (
    // With nothing but the page name, the bar would only repeat the heading under the phone's app bar.
    <div className={cn('flex min-h-header shrink-0 items-center gap-3 border-b px-4 py-2 lg:px-6', crumbs.length === 0 && !actions && 'hidden sm:flex')}>
      <nav aria-label="Breadcrumb" className="min-w-0 flex-1">
        <ol className="flex min-w-0 items-center gap-1 text-sm">
          {/* On a phone only the parent is shown: the page's own heading already names the current item. */}
          {crumbs.map((crumb, index) => (
            <li key={crumb.href} className={cn('min-w-0 shrink items-center gap-1', index === crumbs.length - 1 ? 'flex' : 'hidden sm:flex')}>
              <Link href={crumb.href} className="truncate rounded-sm text-muted-foreground outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring">
                {crumb.label}
              </Link>
              <ChevronRight className={cn('size-3.5 shrink-0 text-muted-foreground', index === crumbs.length - 1 && 'hidden sm:block')} aria-hidden />
            </li>
          ))}
          <li aria-current="page" className={cn('min-w-0 truncate font-medium', crumbs.length > 0 && 'hidden sm:block')}>{current}</li>
        </ol>
      </nav>
      {actions ? <div className="flex shrink-0 items-center gap-2">{actions}</div> : null}
    </div>
  );
}

/**
 * The page's content area. `width` says what the page is for, never one universal cap:
 * data screens (tables, lists) use the width, aligned with the header; reading screens
 * (requirements, forms, a conversation) keep a comfortable line length.
 */
const WIDTH = {
  full: 'max-w-[1600px]',
  wide: 'max-w-6xl',
  reading: 'max-w-3xl',
} as const;

export function PageBody({ className, width, children }: { className?: string; width?: keyof typeof WIDTH; children: ReactNode }) {
  return <div className={cn('w-full px-4 py-6 lg:px-8', width && WIDTH[width], width === 'reading' && 'mx-auto', className)}>{children}</div>;
}

export function PageTitle({ children, description, actions }: { children: ReactNode; description?: ReactNode; actions?: ReactNode }) {
  return (
    <div className="flex flex-wrap items-start justify-between gap-3">
      <div className="grid min-w-0 grid-cols-1 gap-1">
        <h1 className="text-page-title break-words">{children}</h1>
        {description ? <p className="text-body-sm text-muted-foreground">{description}</p> : null}
      </div>
      {actions ? <div className="flex shrink-0 flex-wrap items-center gap-2">{actions}</div> : null}
    </div>
  );
}

/** A titled region inside a page. One heading level, no card chrome. */
export function Section({ title, id, actions, children, className }: { title: string; id: string; actions?: ReactNode; children: ReactNode; className?: string }) {
  return (
    <section aria-labelledby={id} className={cn('grid grid-cols-1 gap-2', className)}>
      <div className="flex min-h-8 items-center justify-between gap-3">
        <h2 id={id} className="text-section-title">{title}</h2>
        {actions}
      </div>
      {children}
    </section>
  );
}

/** A row of controls above a list: search on the left, filters and sort on the right. */
export function Toolbar({ children, className, label }: { children: ReactNode; className?: string; label?: string }) {
  return <div role={label ? 'toolbar' : undefined} aria-label={label} className={cn('flex flex-wrap items-center gap-2', className)}>{children}</div>;
}

export function EmptyState({ title, children, action }: { title: string; children?: ReactNode; action?: ReactNode }) {
  return (
    <div className="grid grid-cols-1 justify-items-start gap-2 rounded-lg bg-muted/40 px-5 py-6">
      <p className="font-medium">{title}</p>
      {children ? <div className="text-body-sm text-muted-foreground">{children}</div> : null}
      {action ? <div className="mt-1 flex flex-wrap gap-2">{action}</div> : null}
    </div>
  );
}

/** A failure the person should see. Never hidden behind a tooltip or a collapsed panel. */
export function ErrorState({ children, action }: { children: ReactNode; action?: ReactNode }) {
  return (
    <div role="alert" className="flex flex-wrap items-start gap-2 rounded-lg bg-destructive/10 px-3 py-2 text-sm text-destructive">
      <AlertTriangle className="mt-0.5 size-4 shrink-0" aria-hidden />
      <div className="min-w-0 flex-1 break-words">{children}</div>
      {action}
    </div>
  );
}

export function LoadingState({ label = 'Loading…' }: { label?: string }) {
  return (
    <p role="status" className="flex items-center gap-2 py-4 text-sm text-muted-foreground">
      <Loader2 className="size-4 motion-safe:animate-spin" aria-hidden />{label}
    </p>
  );
}

/**
 * A small status mark: a dot plus a word, so colour never carries the state alone.
 * Tones follow the semantic colours; `neutral` is for states that need nothing.
 */
export type StatusTone = 'neutral' | 'accent' | 'success' | 'warning' | 'danger' | 'running';
const DOT: Record<StatusTone, string> = {
  neutral: 'bg-muted-foreground/60',
  accent: 'bg-primary',
  success: 'bg-success',
  warning: 'bg-warning',
  danger: 'bg-destructive',
  running: 'bg-status-running motion-safe:animate-pulse',
};
const TEXT: Record<StatusTone, string> = {
  neutral: 'text-muted-foreground',
  accent: 'text-foreground',
  success: 'text-foreground',
  warning: 'text-foreground',
  danger: 'text-destructive',
  running: 'text-foreground',
};

export function StatusIndicator({ tone, children, title, className }: { tone: StatusTone; children: ReactNode; title?: string; className?: string }) {
  return (
    <span title={title} className={cn('inline-flex items-center gap-1.5 text-body-sm whitespace-nowrap', TEXT[tone], className)}>
      <span className={cn('size-2 shrink-0 rounded-full', DOT[tone])} aria-hidden />
      {children}
    </span>
  );
}
