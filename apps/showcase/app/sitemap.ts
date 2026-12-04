import type { MetadataRoute } from 'next';
import { configEntryParams } from '@ax-harness/reference/views/config-entry';
import { referenceSections } from '@ax-harness/reference/lib/sections';
import { SITE } from '@/lib/content';
import { REFERENCE_BASE } from '@/components/reference-base';

export const dynamic = 'force-static';

/** Every published page: the product pages, each reference page and each configuration entry. */
export default function sitemap(): MetadataRoute.Sitemap {
  const product = ['/', '/features/', '/demo/', '/getting-started/', '/getting-started/adopt/', '/getting-started/foundations/', '/getting-started/follow-request/', '/getting-started/debugging/', '/getting-started/codebase/', '/getting-started/work-prompts/', '/getting-started/daily-git/', '/getting-started/own-decisions/', '/getting-started/task-brief/', '/getting-started/review/', '/getting-started/trace-feature/', '/getting-started/commands/', '/roadmap/'];
  const reference = referenceSections(REFERENCE_BASE).flatMap(section => section.pages.map(page => `${page.href}/`));
  const entries = configEntryParams().map(({ kind, id }) => `${REFERENCE_BASE}/config/${kind}/${id}/`);
  return [...product, ...reference, ...entries].map(path => ({ url: `${SITE.url}${path}` }));
}
