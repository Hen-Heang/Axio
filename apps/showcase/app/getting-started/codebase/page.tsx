import { CodebaseGuide, meta } from '@ax-harness/reference/guides/codebase';
import { DOCS_NAV, GUIDE_LINKS } from '@/components/docs-nav';
import { pageMetadata } from '@/lib/metadata';

export const metadata = pageMetadata({ ...meta, path: GUIDE_LINKS.guide('codebase') });

export default function Page() {
  return <CodebaseGuide links={GUIDE_LINKS} nav={DOCS_NAV} />;
}
