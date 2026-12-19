'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { AlertTriangle, GitBranch } from 'lucide-react';
import { DropdownMenuItem, DropdownMenuSeparator } from '@ax-harness/reference/components/ui/dropdown-menu';
import { Popover, PopoverContent, PopoverTrigger } from '@ax-harness/reference/components/ui/popover';
import { MoreMenu } from '@/components/icon-button';
import { StatusIndicator } from '@/components/page';
import { DetailsToggle, openDetails, TerminalDockToggle, ViewSwitcher } from '@/components/workspace-views';
import { SideToggle } from '@/components/side-panel';
import { send } from '@/lib/client/api';

/*
 * The task workspace's header: which task, in which project, on which branch, and its
 * official status where one exists; then the four views, the terminal and details
 * toggles and one More menu. The task's name appears here once. A branch that does not
 * fit the TRD is a short amber note with its explanation on demand, never a large card.
 */

export interface HeaderTrd {
  key: string;
  externalId: string;
  provider: string;
  /** "WE-ADP: RUNNING · 개발중", "Demo: WAIT · 대기", or null for a manual task. */
  officialStatus: string | null;
  originalUrl: string | null;
  verified: number;
  total: number;
}

export interface HeaderBranch {
  name: string | null;
  /** The branch rule's explanation when the branch does not fit the TRD. */
  warning: string | null;
  short: string | null;
}

const TASK_STATUS: Record<string, { label: string; tone: 'neutral' | 'accent' | 'success' | 'warning' }> = {
  open: { label: 'Open', tone: 'accent' },
  blocked: { label: 'Blocked', tone: 'warning' },
  done: { label: 'Done', tone: 'success' },
  abandoned: { label: 'Abandoned', tone: 'neutral' },
};

async function copyText(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    return false;
  }
}

export function WorkspaceHeader({ title, project, trd, branch, taskStatus, terminals, personal = false, unified = false }: {
  title: string;
  project: { id: string; name: string } | null;
  trd: HeaderTrd | null;
  branch: HeaderBranch;
  taskStatus: string;
  /** Whether the task has a project, so the terminal toggle has something to show. */
  terminals: boolean;
  /** A Personal task: the Verify view reads "Tests". */
  personal?: boolean;
  /** The unified Personal workspace: Changes, Tests and Terminal have their own panels from 1024 px. */
  unified?: boolean;
}) {
  const router = useRouter();
  const [note, setNote] = useState<string | null>(null);
  const status = TASK_STATUS[taskStatus] ?? { label: taskStatus, tone: 'neutral' as const };

  function say(text: string) {
    setNote(text);
    window.setTimeout(() => setNote(null), 2500);
  }

  async function refresh() {
    if (!trd) return;
    say('Reading the requirement again…');
    const result = await send('POST', `/api/work/trds/${trd.key}`, {});
    if (result.ok) {
      say('Requirement refreshed. Your local work is kept.');
      router.refresh();
    } else {
      say(result.error);
    }
  }

  return (
    <header className="flex shrink-0 flex-wrap items-center gap-x-3 gap-y-1 border-b px-4 py-2 lg:min-h-header lg:flex-nowrap lg:px-6">
      <div className="min-w-0 flex-1 basis-64">
        <p className="flex min-w-0 items-center gap-1.5 text-xs text-muted-foreground" data-testid={trd ? 'trd-bar' : undefined}>
          {project ? (
            <Link href={`/projects/${project.id}`} className="truncate rounded-sm outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring">{project.name}</Link>
          ) : <span>Project not registered</span>}
          {trd ? (
            <>
              <span aria-hidden>/</span>
              <Link href={`/work/${trd.key}`} className="shrink-0 rounded-sm font-mono outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring" title="Open the TRD page">{trd.externalId}</Link>
            </>
          ) : null}
          {branch.name ? (
            branch.warning ? (
              <Popover>
                <PopoverTrigger asChild>
                  <button type="button" className="inline-flex shrink-0 items-center gap-1 rounded-sm text-warning outline-none hover:underline focus-visible:ring-2 focus-visible:ring-ring" aria-label={`Branch ${branch.name}: ${branch.short ?? 'check the branch'}. Show why`} data-testid="branch-chip">
                    <AlertTriangle className="size-3.5" aria-hidden />
                    <span className="font-mono">{branch.name}</span>
                    <span className="max-sm:hidden">· {branch.short}</span>
                  </button>
                </PopoverTrigger>
                <PopoverContent align="start" className="w-80 text-sm">
                  <p>{branch.warning}</p>
                  <p className="mt-2 text-meta text-muted-foreground">Axio does not switch branches. Change it in your terminal if you need to.</p>
                </PopoverContent>
              </Popover>
            ) : (
              <span className="inline-flex shrink-0 items-center gap-1" title="Current branch">
                <GitBranch className="size-3.5" aria-hidden /><span className="sr-only">Branch </span><span className="font-mono">{branch.name}</span>
              </span>
            )
          ) : null}
        </p>
        <div className="mt-0.5 flex min-w-0 items-center gap-2">
          <h1 className="min-w-0 truncate text-[15px] font-semibold text-ko" title={title}>{title}</h1>
          {trd?.officialStatus ? (
            <span className="shrink-0 text-xs text-muted-foreground" title={trd.provider === 'demo' ? 'Synthetic status from demo data' : 'Official status in WE-ADP. Axio never changes it.'}>{trd.officialStatus}</span>
          ) : trd ? (
            <span className="shrink-0 text-xs text-muted-foreground" title="Imported by hand. A manual task has no official status.">Manual task</span>
          ) : (
            <StatusIndicator tone={status.tone}>{status.label}</StatusIndicator>
          )}
          {trd && trd.total > 0 ? <span className="shrink-0 text-xs text-muted-foreground tabular-nums max-sm:hidden">{trd.verified}/{trd.total} verified</span> : null}
        </div>
      </div>
      <div className="flex shrink-0 items-center gap-1">
        {note ? <span role="status" className="mr-1 max-w-56 truncate text-xs text-muted-foreground">{note}</span> : null}
        <ViewSwitcher personal={personal} unified={unified} />
        <span className="mx-1 h-5 w-px bg-border" aria-hidden />
        {personal && unified ? <SideToggle /> : null}
        {terminals ? <TerminalDockToggle /> : null}
        <DetailsToggle />
        <MoreMenu label="More task actions" compact>
          {trd ? (
            <>
              <DropdownMenuItem asChild><Link href={`/work/${trd.key}`}>Open TRD page</Link></DropdownMenuItem>
              {trd.originalUrl ? (
                <DropdownMenuItem asChild><a href={trd.originalUrl} target="_blank" rel="noreferrer noopener">Open in WE-ADP</a></DropdownMenuItem>
              ) : null}
              <DropdownMenuItem onSelect={() => void copyText(trd.externalId).then(ok => say(ok ? 'TRD ID copied.' : 'Copy failed.'))}>Copy TRD ID</DropdownMenuItem>
            </>
          ) : null}
          {branch.name ? (
            <DropdownMenuItem onSelect={() => void copyText(branch.name!).then(ok => say(ok ? 'Branch name copied.' : 'Copy failed.'))}>Copy branch name</DropdownMenuItem>
          ) : null}
          {trd && trd.provider !== 'manual' ? <DropdownMenuItem onSelect={() => void refresh()}>Refresh requirements</DropdownMenuItem> : null}
          <DropdownMenuSeparator />
          <DropdownMenuItem onSelect={() => openDetails('overview')}>{trd ? 'Requirement' : 'Task details'}</DropdownMenuItem>
          <DropdownMenuItem onSelect={() => openDetails('context')}>View workflow</DropdownMenuItem>
        </MoreMenu>
      </div>
    </header>
  );
}
