import Link from 'next/link';
import { FileDiff, GitBranch, MessageSquarePlus } from 'lucide-react';
import { Button } from '@ax-harness/reference/components/ui/button';
import { StatusIndicator } from '@/components/page';
import { formatWhen } from '@/lib/format';
import type { ResumeView } from '@/lib/resume';

/**
 * Continue: shown on a project page only when there is a conversation to come back to.
 * It opens the conversation as it was; it starts, restarts or re-runs nothing.
 */
export function ResumeCard({ view, projectId }: { view: ResumeView; projectId: string }) {
  return (
    <section aria-labelledby="resume-heading" className="grid gap-2 rounded-lg border px-4 py-3">
      <div className="flex min-w-0 flex-wrap items-baseline gap-x-2 gap-y-0.5">
        <h2 id="resume-heading" className="text-meta font-medium text-muted-foreground">Continue</h2>
        <Link href={view.href} className="min-w-0 truncate text-sm font-medium outline-none hover:underline focus-visible:ring-2 focus-visible:ring-ring">{view.title}</Link>
      </div>
      <ul aria-label="Where it stands" className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted-foreground">
        <li><StatusIndicator tone={view.conversation.tone} className="text-xs">{view.conversation.label}</StatusIndicator></li>
        <li>{formatWhen(view.updatedAt)}</li>
        {view.branch ? <li className="inline-flex items-center gap-1"><GitBranch className="size-3.5" aria-hidden /><span className="sr-only">Branch </span><span className="font-mono">{view.branch}</span></li> : null}
        <li>{view.changed === null ? 'Changes unreadable' : view.changed === 0 ? 'No uncommitted changes' : `${view.changed} uncommitted ${view.changed === 1 ? 'file' : 'files'}`}</li>
        <li><StatusIndicator tone={view.verification.tone} className="text-xs">{view.verification.label}</StatusIndicator></li>
      </ul>
      {view.stale ? <p className="text-xs text-warning">{view.stale}</p> : null}
      <div className="flex flex-wrap items-center gap-2">
        <Button asChild size="sm"><Link href={view.href}>Continue</Link></Button>
        <Button asChild size="sm" variant="ghost"><Link href={`/?project=${encodeURIComponent(projectId)}`}><MessageSquarePlus aria-hidden />New conversation</Link></Button>
        <Button asChild size="sm" variant="ghost"><Link href={`${view.href}&view=changes`}><FileDiff aria-hidden />View changes</Link></Button>
        <span className="text-xs text-muted-foreground">Next: {view.next}</span>
      </div>
    </section>
  );
}
