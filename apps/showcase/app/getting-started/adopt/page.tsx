import { AdoptGuide, meta } from '@ax-harness/reference/guides/adopt';
import { DOCS_NAV, GUIDE_LINKS } from '@/components/docs-nav';
import { pageMetadata } from '@/lib/metadata';

export const metadata = pageMetadata({ ...meta, path: GUIDE_LINKS.guide('adopt') });

export default function Page() {
  return <AdoptGuide links={GUIDE_LINKS} nav={DOCS_NAV} />;
}
