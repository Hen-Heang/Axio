import { TraceFeatureGuide, meta } from '@ax-harness/reference/guides/trace-feature';
import { DOCS_NAV, GUIDE_LINKS } from '@/components/docs-nav';
import { pageMetadata } from '@/lib/metadata';

export const metadata = pageMetadata({ ...meta, path: GUIDE_LINKS.guide('trace-feature') });

export default function Page() {
  return <TraceFeatureGuide links={GUIDE_LINKS} nav={DOCS_NAV} />;
}
