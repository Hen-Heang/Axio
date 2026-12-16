import type { Metadata } from 'next';
import { GuidesOverview, meta } from '@ax-harness/reference/guides/overview';
import { Denied } from '@/components/denied';
import { GUIDE_LINKS, GUIDES_NAV, GUIDES_ROOT } from '@/lib/guides';
import { pageAccess } from '@/lib/server/context';

export const metadata: Metadata = { title: `${meta.title} · Engineering reference`, description: meta.description };

export default async function GuidesPage() {
  const access = await pageAccess();
  if (!access.ok) return <Denied reason={access.reason} />;
  return <GuidesOverview links={GUIDE_LINKS} nav={GUIDES_NAV} current={GUIDES_ROOT} />;
}
