import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { isGuideSlug } from '@ax-harness/reference/lib/guides';
import { GUIDE_PAGES } from '@ax-harness/reference/guides/registry';
import { Denied } from '@/components/denied';
import { GUIDE_LINKS, GUIDES_NAV } from '@/lib/guides';
import { pageAccess } from '@/lib/server/context';

interface Params {
  params: Promise<{ slug: string }>;
}

export async function generateMetadata({ params }: Params): Promise<Metadata> {
  const { slug } = await params;
  if (!isGuideSlug(slug)) return { title: 'Not found · Engineering reference' };
  const { meta } = GUIDE_PAGES[slug];
  return { title: `${meta.title} · Guides`, description: meta.description };
}

/** One shared guide. Only the registered slugs reach a page; anything else is a 404. */
export default async function GuidePage({ params }: Params) {
  const access = await pageAccess();
  if (!access.ok) return <Denied reason={access.reason} />;
  const { slug } = await params;
  if (!isGuideSlug(slug)) notFound();
  const { Page } = GUIDE_PAGES[slug];
  return <Page links={GUIDE_LINKS} nav={GUIDES_NAV} />;
}
