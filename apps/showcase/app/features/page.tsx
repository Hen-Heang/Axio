import Link from 'next/link';
import { PageIntro } from '@/components/section';
import { Screenshot } from '@/components/screenshot';
import { StatusBadge } from '@/components/status-badge';
import { textLink } from '@/components/links';
import { FEATURES, docs } from '@/lib/content';
import { pageMetadata } from '@/lib/metadata';

export const metadata = pageMetadata({
  title: 'Features',
  description: 'What Axio does today: local projects, tasks with a lifecycle, a prompt library, read-only Claude Code and manual sessions, structured results and the engineering reference — with the limits of each.',
  path: '/features/',
});

const ROWS = [
  ['problem', 'The problem'],
  ['how', 'How you use it'],
  ['output', 'What you get'],
  ['limits', 'Current limits'],
] as const;

export default function FeaturesPage() {
  return (
    <>
      <PageIntro eyebrow="Features" title="What Axio does, and where it stops">
        <p>
          Each capability below exists in the local application and is covered by its tests. Screenshots are captures of the
          real build with synthetic records. For what is not built yet, see the <Link href="/roadmap/" className={textLink}>roadmap</Link>;
          for every detail, the <a href={docs('docs/workbench.md')} className={textLink}>Axio documentation</a>.
        </p>
      </PageIntro>
      <nav aria-label="Features on this page" className="mx-auto max-w-6xl px-4 pb-10 lg:px-6">
        <ul className="flex flex-wrap gap-2 text-sm">
          {FEATURES.map(feature => (
            <li key={feature.id}>
              <a href={`#${feature.id}`} className="inline-flex h-8 items-center rounded-full border px-3 text-muted-foreground outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring">
                {feature.title}
              </a>
            </li>
          ))}
        </ul>
      </nav>
      <div className="mx-auto flex max-w-6xl flex-col px-4 pb-16 lg:px-6">
        {FEATURES.map((feature, index) => (
          <section key={feature.id} id={feature.id} aria-labelledby={`${feature.id}-title`} className={`grid scroll-mt-20 grid-cols-1 gap-8 border-t py-12 ${feature.screen ? 'lg:grid-cols-[minmax(0,1fr)_minmax(0,1.25fr)]' : ''}`}>
            <div className="flex flex-col gap-4">
              <div className="flex flex-wrap items-center gap-3">
                <span className="font-mono text-xs text-muted-foreground">{String(index + 1).padStart(2, '0')}</span>
                <StatusBadge status={feature.status} />
              </div>
              <h2 id={`${feature.id}-title`} className="text-xl font-semibold tracking-tight">{feature.title}</h2>
              <p className="text-[0.9375rem] text-muted-foreground">{feature.summary}</p>
              <dl className={`grid grid-cols-1 gap-4 pt-2 ${feature.screen ? '' : 'sm:grid-cols-2 lg:grid-cols-4 lg:gap-8'}`}>
                {ROWS.map(([key, label]) => (
                  <div key={key} className="grid grid-cols-1 gap-1">
                    <dt className="text-xs font-medium tracking-wide text-muted-foreground uppercase">{label}</dt>
                    <dd className="text-sm text-pretty">{feature[key]}</dd>
                  </div>
                ))}
              </dl>
            </div>
            {feature.screen ? <Screenshot id={feature.screen} className="self-start" /> : null}
          </section>
        ))}
      </div>
    </>
  );
}
