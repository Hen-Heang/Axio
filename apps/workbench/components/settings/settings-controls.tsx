import { useId, useState, type ReactNode } from 'react';
import { CircleHelp } from 'lucide-react';
import { cn } from '@ax-harness/reference/lib/utils';

/*
 * Compact settings rows: a label on the left, the control on the right, and any longer
 * explanation behind a help button (contextual help) instead of printed on the page.
 */

export function SettingsGroup({ title, children }: { title?: string; children: ReactNode }) {
  return (
    <div className="grid gap-1">
      {title ? <h3 className="text-meta font-medium text-muted-foreground">{title}</h3> : null}
      {/* Rows separated by quiet dividers, not boxed: spacing does the grouping. */}
      <div className="divide-y divide-border/60">{children}</div>
    </div>
  );
}

export function SettingRow({
  label, htmlFor, description, help, children,
}: {
  label: string;
  /** The control's id, so the label names it; omit when the control names itself. */
  htmlFor?: string;
  /** One short line under the label. */
  description?: ReactNode;
  /** Longer explanation, shown only when the help button is pressed. */
  help?: ReactNode;
  children: ReactNode;
}) {
  const [open, setOpen] = useState(false);
  const helpId = useId();
  const Label = htmlFor ? 'label' : 'span';
  return (
    <div className="grid gap-2 py-3">
      <div className="flex min-h-8 flex-wrap items-center gap-x-4 gap-y-2">
        <div className="flex min-w-0 flex-1 items-center gap-1">
          <div className="grid min-w-0">
            <Label {...(htmlFor ? { htmlFor } : {})} className="text-sm font-medium">{label}</Label>
            {description ? <span className="text-body-sm text-muted-foreground">{description}</span> : null}
          </div>
          {help ? (
            <button
              type="button"
              aria-expanded={open}
              aria-controls={helpId}
              aria-label={`About ${label}`}
              title={`About ${label}`}
              onClick={() => setOpen(value => !value)}
              className="inline-grid size-6 shrink-0 place-items-center rounded-md text-muted-foreground outline-none hover:bg-muted hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring"
            >
              <CircleHelp className="size-3.5" aria-hidden />
            </button>
          ) : null}
        </div>
        <div className="flex shrink-0 items-center gap-2">{children}</div>
      </div>
      {help ? <div id={helpId} hidden={!open} className="grid gap-2 rounded-md bg-muted/60 p-2.5 text-xs text-muted-foreground">{help}</div> : null}
    </div>
  );
}

/** An on/off switch. The visible label comes from the row; `label` names it for assistive technology. */
export function Switch({ checked, onChange, label, disabled, id }: { checked: boolean; onChange: (next: boolean) => void; label: string; disabled?: boolean; id?: string }) {
  return (
    <button
      id={id}
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      disabled={disabled}
      onClick={() => onChange(!checked)}
      className={cn(
        'relative inline-flex h-5 w-9 shrink-0 items-center rounded-full border border-transparent outline-none transition-colors focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background disabled:cursor-not-allowed disabled:opacity-50',
        checked ? 'bg-primary' : 'bg-input',
      )}
    >
      <span className={cn('inline-block size-4 rounded-full bg-background shadow-sm transition-transform motion-reduce:transition-none', checked ? 'translate-x-4' : 'translate-x-0')} />
    </button>
  );
}

export const COMPACT_SELECT = 'h-control rounded-md border border-input bg-background px-2 text-sm outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50';

/** A row of mutually exclusive buttons, for a choice with two to four short options. */
export function Segmented<T extends string>({ label, value, options, onChange }: { label: string; value: T; options: readonly { value: T; label: string; Icon?: React.ComponentType<{ className?: string }> }[]; onChange: (next: T) => void }) {
  return (
    <div role="group" aria-label={label} className="flex rounded-md border p-0.5">
      {options.map(({ value: option, label: text, Icon }) => (
        <button
          key={option}
          type="button"
          aria-pressed={value === option}
          onClick={() => onChange(option)}
          className={cn(
            'flex h-7 items-center justify-center gap-1.5 rounded-sm px-2.5 text-xs outline-none transition-colors focus-visible:ring-2 focus-visible:ring-ring',
            value === option ? 'bg-accent font-medium text-accent-foreground' : 'text-muted-foreground hover:text-foreground',
          )}
        >
          {Icon ? <Icon className="size-3.5" aria-hidden /> : null}
          {text}
        </button>
      ))}
    </div>
  );
}
