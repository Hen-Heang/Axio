import { WorkPromptsGuide, meta } from '@ax-harness/reference/guides/work-prompts';
import { DOCS_NAV, GUIDE_LINKS } from '@/components/docs-nav';
import { pageMetadata } from '@/lib/metadata';

export const metadata = pageMetadata({ ...meta, path: GUIDE_LINKS.guide('work-prompts') });

export default function Page() {
  return <WorkPromptsGuide links={GUIDE_LINKS} nav={DOCS_NAV} />;
}
