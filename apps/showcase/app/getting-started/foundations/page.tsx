import { FoundationsGuide, meta } from '@ax-harness/reference/guides/foundations';
import { DOCS_NAV, GUIDE_LINKS } from '@/components/docs-nav';
import { pageMetadata } from '@/lib/metadata';

export const metadata = pageMetadata({ ...meta, path: GUIDE_LINKS.guide('foundations') });

export default function Page() {
  return <FoundationsGuide links={GUIDE_LINKS} nav={DOCS_NAV} />;
}
