import { ReviewGuide, meta } from '@ax-harness/reference/guides/review';
import { DOCS_NAV, GUIDE_LINKS } from '@/components/docs-nav';
import { pageMetadata } from '@/lib/metadata';

export const metadata = pageMetadata({ ...meta, path: GUIDE_LINKS.guide('review') });

export default function Page() {
  return <ReviewGuide links={GUIDE_LINKS} nav={DOCS_NAV} />;
}
