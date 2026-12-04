import { TaskBriefGuide, meta } from '@ax-harness/reference/guides/task-brief';
import { DOCS_NAV, GUIDE_LINKS } from '@/components/docs-nav';
import { pageMetadata } from '@/lib/metadata';

export const metadata = pageMetadata({ ...meta, path: GUIDE_LINKS.guide('task-brief') });

export default function Page() {
  return <TaskBriefGuide links={GUIDE_LINKS} nav={DOCS_NAV} />;
}
