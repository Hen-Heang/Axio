import { MessageSquareText } from 'lucide-react';
import { CopyButton } from './copy-button';

/**
 * A copyable plain-language prompt. It wraps rather than scrolls, because it is prose, not a
 * command, and it is tinted with the accent so a prompt never looks like a shell snippet.
 */
export function PromptBlock({ label, value }: { label: string; value: string }) {
  return (
    <div className="min-w-0 overflow-hidden rounded-lg border border-primary/25 bg-accent/60">
      <div className="flex items-center justify-between gap-2 border-b border-primary/20 py-1.5 pr-1.5 pl-3">
        <span className="flex min-w-0 items-center gap-2 text-sm font-medium text-accent-foreground">
          <MessageSquareText className="size-4 shrink-0" aria-hidden />
          <span className="truncate">{label}</span>
        </span>
        <CopyButton text={value} label={`Copy: ${label}`} />
      </div>
      <p className="whitespace-pre-wrap break-words p-4 text-sm leading-6">{value}</p>
    </div>
  );
}
