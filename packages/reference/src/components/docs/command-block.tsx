import { CopyButton } from './copy-button';

/**
 * A shell snippet, or a captioned code file, with a copy button. It may scroll sideways on a
 * phone, so it can take focus. It keeps a dark surface in both themes, so code never reads
 * as prose; every text colour on it meets WCAG AA.
 */
export function CommandBlock({ commands, label, caption = 'terminal' }: { commands: string; label: string; caption?: string }) {
  return (
    <div className="relative min-w-0 overflow-hidden rounded-lg border border-zinc-800 bg-zinc-950 text-zinc-100 shadow-sm">
      <div className="flex items-center justify-between gap-2 border-b border-zinc-800 bg-zinc-900 py-1.5 pr-1.5 pl-3">
        <span className="flex min-w-0 items-center gap-2">
          {caption === 'terminal' ? <span aria-hidden className="font-mono text-xs text-zinc-500">$</span> : null}
          <span className="truncate font-mono text-xs text-zinc-400">{caption}</span>
        </span>
        <CopyButton
          text={commands}
          label={`Copy: ${label}`}
          className="border-zinc-700 bg-zinc-900 text-zinc-300 hover:bg-zinc-800 hover:text-white"
        />
      </div>
      <pre tabIndex={0} role="region" aria-label={label} className="overflow-x-auto px-4 py-3.5 font-mono text-[0.8125rem] leading-6 outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-indigo-300">
        <code>{commands}</code>
      </pre>
    </div>
  );
}
