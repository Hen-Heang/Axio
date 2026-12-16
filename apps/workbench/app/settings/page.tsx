import type { Metadata } from 'next';
import { Denied } from '@/components/denied';
import { PageBody, PageHeader } from '@/components/page';
import { ProviderSettings } from '@/components/provider-settings';
import { LayoutSettings } from '@/components/layout-settings';
import packageJson from '../../package.json';
import { pageAccess, store } from '@/lib/server/context';
import { t } from '@/lib/i18n';
import { providerStatus } from '@/lib/server/workspace';

export const dynamic = 'force-dynamic';
export const metadata: Metadata = { title: 'Settings' };

/** Every keyboard shortcut the workbench has, in one place. */
const SHORTCUTS: { keys: string; action: string }[] = [
  { keys: '⌘K / Ctrl+K', action: t('shortcuts.palette') },
  { keys: '⌘ / Ctrl + Enter', action: t('shortcuts.send') },
  { keys: 'Alt+1 / Alt+2 / Alt+3 (⌥ on a Mac)', action: t('shortcuts.views') },
  { keys: '⌘F / Ctrl+F', action: t('shortcuts.findInConversation') },
  { keys: 'Ctrl+`', action: t('shortcuts.terminal') },
  { keys: 'Alt+1 to Alt+4', action: t('shortcuts.terminalSessions') },
  { keys: '← → Home End', action: t('shortcuts.tabs') },
  { keys: '← → (Shift for larger steps)', action: t('shortcuts.resize') },
  { keys: 'Esc', action: t('shortcuts.escape') },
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
          Axio {packageJson.version} · Experimental · Local only: it serves 127.0.0.1, is never deployed, and starts an AI client only when you click.
        </p>
      </section>
      </PageBody>
    </>
  );
}
