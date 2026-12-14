import Link from 'next/link';
import { PageIntro } from '@/components/section';
import { StatusBadge } from '@/components/status-badge';
import { textLink } from '@/components/links';
import { CAPABILITIES, docs, type Status } from '@/lib/content';
import { pageMetadata } from '@/lib/metadata';

export const metadata = pageMetadata({
  title: 'Roadmap',
  description: 'Which Axio and AX Harness capabilities are implemented, experimental or planned, checked against the source.',
  path: '/roadmap/',
});

const ORDER: Status[] = ['Implemented', 'Experimental', 'Planned'];

const MEANING: Record<Status, string> = {
  Implemented: 'Built and covered by automated tests.',
  Experimental: 'Built, but with limits that matter or little real use so far.',
  Planned: 'Not built. No date is promised.',
};

const NEXT = [
  'Editing sessions with per-tool approvals, so an assistant can propose changes you accept one by one.',
  'A diff view of what changed in a registered project, read-only.',
  'Running a project’s declared checks from a task, with real outcomes recorded beside the claims.',
  'Recording phase moves and approvals with their time and reason.',
  'Codex as a second assistant, alongside manual sessions.',
] as const;

export default function RoadmapPage() {
  return (
    <>
      <PageIntro eyebrow="Roadmap" title="What exists, what is experimental, what is planned">
        <p>
          Status here was checked against the source and the <a href={docs('README.md')} className={textLink}>README</a> for
          this release. Planned items are intentions, not commitments. The harness’s own definitions carry their labels in the <Link href="/reference/" className={textLink}>reference</Link>.
        </p>
      </PageIntro>
      <div className="mx-auto flex max-w-6xl flex-col gap-14 px-4 pb-16 lg:px-6">
        <section aria-labelledby="matrix-title" className="flex flex-col gap-4">
          <h2 id="matrix-title" className="text-lg font-semibold tracking-tight">Capability matrix</h2>
          <dl className="grid grid-cols-1 gap-3 text-sm sm:grid-cols-3">
            {ORDER.map(status => (
              <div key={status} className="flex flex-col gap-1.5">
                <dt><StatusBadge status={status} /></dt>
                <dd className="text-muted-foreground">{MEANING[status]}</dd>
              </div>
            ))}
          </dl>
          {/* A wide table scrolls inside its own region on a phone. */}
          <div tabIndex={0} role="region" aria-labelledby="matrix-title" className="overflow-x-auto rounded-lg border outline-none focus-visible:ring-2 focus-visible:ring-ring">
            <table className="w-full min-w-[40rem] text-left text-sm">
              <thead className="bg-muted text-xs text-muted-foreground">
                <tr>
                  <th scope="col" className="px-4 py-2.5 font-medium">Capability</th>
                  <th scope="col" className="px-4 py-2.5 font-medium">Status</th>
                  <th scope="col" className="px-4 py-2.5 font-medium">Where</th>
                  <th scope="col" className="px-4 py-2.5 font-medium">Notes</th>
                </tr>
              </thead>
              <tbody className="divide-y">
                {ORDER.flatMap(status => CAPABILITIES.filter(item => item.status === status)).map(item => (
                  <tr key={item.name} className="align-top">
                    <th scope="row" className="px-4 py-3 font-medium">{item.name}</th>
                    <td className="px-4 py-3"><StatusBadge status={item.status} /></td>
                    <td className="px-4 py-3 whitespace-nowrap text-muted-foreground">{item.where}</td>
                    <td className="px-4 py-3 text-muted-foreground text-pretty">{item.note}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>

        <section aria-labelledby="next-title" className="grid grid-cols-1 gap-6 lg:grid-cols-2">
          <div className="flex flex-col gap-3">
            <h2 id="next-title" className="text-lg font-semibold tracking-tight">Likely next</h2>
            <p className="text-sm text-muted-foreground">In rough order. Each would ship behind the same rules: nothing runs without your click, and nothing unverified is shown as verified.</p>
            <ol className="grid grid-cols-1 gap-2 text-sm">
              {NEXT.map((item, index) => (
                <li key={item} className="flex gap-3 rounded-lg border border-dashed p-3">
                  <span aria-hidden className="font-mono text-xs text-muted-foreground">{index + 1}</span>
                  <span>{item}</span>
                </li>
              ))}
            </ol>
          </div>
          <div className="flex flex-col gap-3">
            <h2 className="text-lg font-semibold tracking-tight">About subscriptions</h2>
            <div className="flex flex-col gap-3 text-sm text-muted-foreground text-pretty">
              <p>
                Axio starts your own installed, unmodified Claude Code program, signed in with your own account. It never reads that
                program’s credentials, never offers a Claude login of its own and never routes anyone’s plan for them.
              </p>
              <p>
                Anthropic’s terms allow signing in to Claude Code with your own subscription and forbid third parties from offering Claude
                login or routing plan credentials for their users. They do not say whether a personal tool may start the program for its
                owner, so Claude Code stays off until you turn it on, and Settings explains this first.
              </p>
              <p>
                Usage counts against your own plan’s limits. Nothing here offers unlimited or free model access, and manual sessions work
                with any assistant without Axio starting anything.
              </p>
            </div>
          </div>
        </section>
      </div>
    </>
  );
}
