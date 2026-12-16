import { DailyGitGuide, meta } from '@ax-harness/reference/guides/daily-git';
import { DOCS_NAV, GUIDE_LINKS } from '@/components/docs-nav';
import { pageMetadata } from '@/lib/metadata';

export const metadata = pageMetadata({ ...meta, path: GUIDE_LINKS.guide('daily-git') });

export default function Page() {
  return <DailyGitGuide links={GUIDE_LINKS} nav={DOCS_NAV} />;
}
