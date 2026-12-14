import type { Metadata } from 'next';
import { Denied } from '@/components/denied';
import { PageBody, PageHeader } from '@/components/page';
import { ProviderSettings } from '@/components/provider-settings';
import { LayoutSettings } from '@/components/layout-settings';
import packageJson from '../../package.json';
import { pageAccess, store } from '@/lib/server/context';
import { providerStatus } from '@/lib/server/workspace';

export const dynamic = 'force-dynamic';
export const metadata: Metadata = { title: 'Settings' };

/** Every keyboard shortcut the workbench has, in one place. */
const SHORTCUTS: { keys: string; action: string }[] = [
  { keys: '⌘K / Ctrl+K', action: 'Open the command palette: projects, tasks, sessions, templates, views and settings' },
  { keys: '⌘ / Ctrl + Enter', action: 'Send from a composer, or record a pasted reply' },
  { keys: '← → Home End', action: 'Move between Code, Agent and Review, or between task panel tabs, when one has focus' },
  { keys: '← → (Shift for larger steps)', action: 'Resize the task panel when its edge has focus' },
  { keys: 'Esc', action: 'Close the command palette and return focus' },
];

export default async function SettingsPage() {
  const access = await pageAccess();
  if (!access.ok) return <Denied reason={access.reason} />;
  const status = await providerStatus();
  return (
    <>
      <PageHeader current="Settings" />
      <PageBody className="grid max-w-3xl grid-cols-1 gap-6">
      <div>
        <h1 className="text-xl font-semibold tracking-tight">Settings</h1>
        <p className="text-sm text-muted-foreground">Records are kept in <span className="break-all font-mono text-xs">{store().home}</span>, outside every repository.</p>
      </div>
      <ProviderSettings status={status} />
      <LayoutSettings />
      <section aria-labelledby="shortcuts-heading" className="grid grid-cols-1 gap-3 border-t pt-6">
        <h2 id="shortcuts-heading" className="text-sm font-semibold">Keyboard shortcuts</h2>
        <dl className="divide-y rounded-lg border text-sm">
          {SHORTCUTS.map(shortcut => (
            <div key={shortcut.keys} className="grid grid-cols-1 gap-1 px-3 py-2 sm:grid-cols-[13rem_minmax(0,1fr)] sm:gap-3">
              <dt className="font-mono text-xs">{shortcut.keys}</dt>
              <dd className="text-muted-foreground">{shortcut.action}</dd>
            </div>
          ))}
        </dl>
      </section>
      <section aria-labelledby="about-heading" className="grid grid-cols-1 gap-2 border-t pt-6">
        <h2 id="about-heading" className="text-sm font-semibold">About</h2>
        <p className="text-sm text-muted-foreground">
          Axweft {packageJson.version} · Experimental · Local only: it serves 127.0.0.1, is never deployed, and starts an AI client only when you click.
        </p>
      </section>
      </PageBody>
    </>
  );
}
