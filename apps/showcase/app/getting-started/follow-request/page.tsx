import { FollowRequestGuide, meta } from '@ax-harness/reference/guides/follow-request';
import { DOCS_NAV, GUIDE_LINKS } from '@/components/docs-nav';
import { pageMetadata } from '@/lib/metadata';

export const metadata = pageMetadata({ ...meta, path: GUIDE_LINKS.guide('follow-request') });

export default function Page() {
  return <FollowRequestGuide links={GUIDE_LINKS} nav={DOCS_NAV} />;
}
