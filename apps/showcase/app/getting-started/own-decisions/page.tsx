import { OwnDecisionsGuide, meta } from '@ax-harness/reference/guides/own-decisions';
import { DOCS_NAV, GUIDE_LINKS } from '@/components/docs-nav';
import { pageMetadata } from '@/lib/metadata';

export const metadata = pageMetadata({ ...meta, path: GUIDE_LINKS.guide('own-decisions') });

export default function Page() {
  return <OwnDecisionsGuide links={GUIDE_LINKS} nav={DOCS_NAV} />;
}
