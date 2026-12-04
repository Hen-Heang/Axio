import { CommandsGuide, meta } from '@ax-harness/reference/guides/commands';
import { DOCS_NAV, GUIDE_LINKS } from '@/components/docs-nav';
import { pageMetadata } from '@/lib/metadata';

export const metadata = pageMetadata({ ...meta, path: GUIDE_LINKS.guide('commands') });

export default function Page() {
  return <CommandsGuide links={GUIDE_LINKS} nav={DOCS_NAV} />;
}
