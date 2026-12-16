import type { Metadata } from 'next';
import { Denied } from '@/components/denied';
import { PageHeader } from '@/components/page';
import { SettingsPage as SettingsPageView } from '@/components/settings/settings-page';
import { parseSection } from '@/lib/settings-sections';
import { pageAccess, store } from '@/lib/server/context';
import { providerStatus } from '@/lib/server/workspace';

export const dynamic = 'force-dynamic';
export const metadata: Metadata = { title: 'Settings' };

/**
 * Settings as a page, for direct links: /settings?section=terminal opens that section.
 * Elsewhere in Axio the same view opens as a dialog over the current screen.
 */
export default async function SettingsPage({ searchParams }: { searchParams: Promise<{ section?: string | string[] }> }) {
  const access = await pageAccess();
  if (!access.ok) return <Denied reason={access.reason} />;
  const [status, params] = await Promise.all([providerStatus(), searchParams]);
  const section = parseSection(typeof params.section === 'string' ? params.section : null);
  return (
    <>
      <PageHeader current="Settings" />
      <div className="mx-auto flex w-full max-w-5xl flex-1 px-0 md:px-6 md:py-6">
        <div className="min-h-[70vh] w-full overflow-hidden border-y md:rounded-xl md:border">
          <SettingsPageView initialSection={section} initialStatus={status} initialHome={store().home} />
        </div>
      </div>
    </>
  );
}
