import { DebuggingGuide, meta } from '@ax-harness/reference/guides/debugging';
import { DOCS_NAV, GUIDE_LINKS } from '@/components/docs-nav';
import { pageMetadata } from '@/lib/metadata';

export const metadata = pageMetadata({ ...meta, path: GUIDE_LINKS.guide('debugging') });

export default function Page() {
  return <DebuggingGuide links={GUIDE_LINKS} nav={DOCS_NAV} />;
}
