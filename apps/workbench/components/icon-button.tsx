'use client';

import { forwardRef, type ComponentProps, type ReactNode } from 'react';
import { MoreHorizontal } from 'lucide-react';
import { cn } from '@ax-harness/reference/lib/utils';
import { Tooltip, TooltipContent, TooltipTrigger } from '@ax-harness/reference/components/ui/tooltip';
import { DropdownMenu, DropdownMenuContent, DropdownMenuTrigger } from '@ax-harness/reference/components/ui/dropdown-menu';

/*
 * Icon-only actions. Every one has an accessible name (`label`) and shows the same
 * words as a tooltip on hover and keyboard focus, so nothing depends on recognising a
 * glyph. 34 px by default, 30 px compact.
 */

const BASE = 'inline-grid shrink-0 place-items-center rounded-md text-muted-foreground outline-none transition-colors hover:bg-muted hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring disabled:pointer-events-none disabled:opacity-50 aria-expanded:bg-muted aria-expanded:text-foreground [&_svg]:size-4';

export type IconButtonProps = ComponentProps<'button'> & { label: string; compact?: boolean | undefined; shortcut?: string | undefined };

export const IconButton = forwardRef<HTMLButtonElement, IconButtonProps>(function IconButton({ label, compact, shortcut, className, children, ...props }, ref) {
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <button ref={ref} type="button" aria-label={label} className={cn(BASE, compact ? 'size-control-compact' : 'size-control', className)} {...props}>
          {children}
        </button>
      </TooltipTrigger>
      <TooltipContent>{label}{shortcut ? <kbd className="ml-1.5 opacity-70">{shortcut}</kbd> : null}</TooltipContent>
    </Tooltip>
  );
});

/** The "More" menu: secondary actions of one section, behind a single icon button. */
export function MoreMenu({ label = 'More actions', children, compact }: { label?: string; children: ReactNode; compact?: boolean | undefined }) {
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <IconButton label={label} compact={compact}><MoreHorizontal aria-hidden /></IconButton>
      </DropdownMenuTrigger>
      <DropdownMenuContent>{children}</DropdownMenuContent>
    </DropdownMenu>
  );
}
