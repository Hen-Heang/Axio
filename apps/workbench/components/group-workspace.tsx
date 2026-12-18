'use client';

import { TestExplorer } from '@/components/test-explorer';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useState, type ReactNode } from 'react';
import { ArrowDown, ArrowUp, ChevronDown, Eye, GitBranch, MessageSquare, Plus, X } from 'lucide-react';
import { Button } from '@ax-harness/reference/components/ui/button';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuSeparator, DropdownMenuTrigger } from '@ax-harness/reference/components/ui/dropdown-menu';
import { AddProjectButton } from '@/components/add-project-dialog';
import { Dialog } from '@/components/dialog';
import { Field, FormError, Select, TextInput } from '@/components/fields';
import { IconButton, MoreMenu } from '@/components/icon-button';
import { EmptyState, Section, StatusIndicator } from '@/components/page';
import { send } from '@/lib/client/api';
import { GROUP_ROLE_OPTIONS } from '@/lib/group-roles';
import type { GroupView, RepoProfile } from '@/lib/group-types';

interface Choice { id: string; name: string }

function gitLine(profile: RepoProfile | undefined): string | null {
  const git = profile?.git;
  if (!git) return null;
  const parts: string[] = [];
  if (git.upstream) {
    const sync = [git.ahead ? `${git.ahead} ahead` : '', git.behind ? `${git.behind} behind` : ''].filter(Boolean).join(', ');
    parts.push(`${git.upstream}${sync ? ` (${sync})` : ''}`);
  } else parts.push('no upstream');
  const changed = git.staged + git.unstaged + git.untracked;
  parts.push(changed === 0 ? 'no changes' : `${changed} changed`);
  if (git.staged > 0) parts.push(`${git.staged} staged`);
  if (git.conflicts > 0) parts.push(`${git.conflicts} conflicted`);
  return parts.join(' · ');
}

/**
 * The group's repositories, in order, with their role, stack and Git state. Every change
 * here edits Axio's own record of the group; nothing in a repository is touched.
 */
export function GroupWorkspace({ group, profiles, available, services }: { group: GroupView; profiles: Record<string, RepoProfile>; available: Choice[]; services?: ReactNode }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [adding, setAdding] = useState(available[0]?.id ?? '');
  const [renaming, setRenaming] = useState<string | null>(null);

  const change = async (body: Record<string, unknown>) => {
    setBusy(true);
    setError(null);
    const reply = await send('PATCH', `/api/groups/${group.id}`, body);
    setBusy(false);
    if (!reply.ok) {
      setError(reply.error);
      return false;
    }
    router.refresh();
    return true;
  };

  return (
    <div className="grid gap-8">
      <header className="flex flex-wrap items-start justify-between gap-3">
        <div className="grid gap-1">
          <h1 className="text-xl font-semibold">{group.name}</h1>
          <p className="text-sm text-muted-foreground">
            Project group · {group.members.length} {group.members.length === 1 ? 'repository' : 'repositories'}
            {group.archived ? ' · Archived' : ''}
          </p>
        </div>
        <div className="flex items-center gap-1">
          {group.primaryProjectId ? (
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button size="sm"><MessageSquare aria-hidden />New conversation<ChevronDown aria-hidden /></Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end">
                <DropdownMenuLabel>Where it works</DropdownMenuLabel>
                {group.members.map(member => (
                  <DropdownMenuItem key={member.projectId} asChild>
                    <Link href={`/?project=${member.projectId}&new=1`}>
                      {member.name}<span className="ml-auto pl-3 text-xs text-muted-foreground">{GROUP_ROLE_OPTIONS.find(option => option.value === member.role)?.label}</span>
                    </Link>
                  </DropdownMenuItem>
                ))}
                {group.members.length > 1 ? (
                  <>
                    <DropdownMenuSeparator />
                    <DropdownMenuItem asChild>
                      <Link href={`/?project=${group.primaryProjectId}&new=1&group=${group.id}`}>Across the group<span className="ml-auto pl-3 text-xs text-muted-foreground">in {group.members.find(member => member.projectId === group.primaryProjectId)?.name}</span></Link>
                    </DropdownMenuItem>
                  </>
                ) : null}
              </DropdownMenuContent>
            </DropdownMenu>
          ) : null}
          <MoreMenu label="More for this group">
            <DropdownMenuItem onSelect={() => setRenaming(group.name)}>Rename…</DropdownMenuItem>
            {group.archived
              ? <DropdownMenuItem onSelect={() => void change({ op: 'restore' })}>Restore group</DropdownMenuItem>
              : <DropdownMenuItem onSelect={() => void change({ op: 'archive' })}>Archive group</DropdownMenuItem>}
          </MoreMenu>
        </div>
      </header>

      {group.archived ? (
        <p role="status" className="rounded-md border px-3 py-2 text-sm text-muted-foreground">
          Archived: hidden from Home. Its repositories, tasks and conversations are kept. <button type="button" className="underline underline-offset-2" onClick={() => void change({ op: 'restore' })}>Restore</button>
        </p>
      ) : null}
      {group.hidden > 0 ? (
        <p className="text-sm text-muted-foreground">
          {group.hidden} {group.hidden === 1 ? 'repository is' : 'repositories are'} not shown: moved to Work or removed from Axio.
        </p>
      ) : null}
      <FormError message={error} />

      {services}

      <Section title="Repositories" id="group-repositories-heading">
        {group.members.length === 0 ? (
          <EmptyState title="No repositories yet">Add a registered Personal repository below.</EmptyState>
        ) : (
          <ol aria-label="Repositories in this group" className="grid divide-y divide-border/60 rounded-md border">
            {group.members.map((member, index) => {
              const profile = profiles[member.projectId];
              const line = gitLine(profile);
              const primary = group.primaryProjectId === member.projectId;
              const preview = group.previewProjectId === member.projectId;
              return (
                <li key={member.projectId} data-member={member.projectId} className="grid gap-2 px-3 py-3 sm:grid-cols-[minmax(0,1fr)_auto] sm:items-center">
                  <div className="grid min-w-0 gap-0.5">
                    <span className="flex min-w-0 flex-wrap items-center gap-2">
                      <Link href={`/projects/${member.projectId}`} className="truncate text-sm font-medium underline-offset-2 hover:underline">{member.name}</Link>
                      {primary ? <StatusIndicator tone="accent">Primary</StatusIndicator> : null}
                      {preview ? <StatusIndicator tone="neutral">Preview</StatusIndicator> : null}
                    </span>
                    <span className="truncate font-mono text-xs text-muted-foreground" title={member.root}>{member.root}</span>
                    {profile && !profile.available ? <span className="text-xs text-destructive">{profile.reason}</span> : null}
                    {profile?.found.length ? <span className="text-xs text-muted-foreground">{profile.found.join(' · ')}</span> : null}
                    {profile?.git ? (
                      <span className="inline-flex flex-wrap items-center gap-1 text-xs text-muted-foreground">
                        <GitBranch className="size-3" aria-hidden /><span className="font-mono">{profile.git.branch ?? 'detached'}</span>{line ? ` · ${line}` : ''}
                      </span>
                    ) : null}
                  </div>
                  <div className="flex flex-wrap items-center gap-1">
                    <Select aria-label={`Role of ${member.name}`} value={member.role} disabled={busy} onChange={event => void change({ op: 'role', projectId: member.projectId, role: event.target.value })} className="h-8 w-auto">
                      {GROUP_ROLE_OPTIONS.map(option => <option key={option.value} value={option.value}>{option.label}</option>)}
                    </Select>
                    <IconButton label={`Move ${member.name} up`} compact disabled={busy || index === 0} onClick={() => void change({ op: 'move', projectId: member.projectId, index: index - 1 })}><ArrowUp aria-hidden /></IconButton>
                    <IconButton label={`Move ${member.name} down`} compact disabled={busy || index === group.members.length - 1} onClick={() => void change({ op: 'move', projectId: member.projectId, index: index + 1 })}><ArrowDown aria-hidden /></IconButton>
                    <MoreMenu label={`More for ${member.name}`} compact>
                      <DropdownMenuItem disabled={primary} onSelect={() => void change({ op: 'primary', projectId: member.projectId })}><MessageSquare aria-hidden />Make primary</DropdownMenuItem>
                      <DropdownMenuItem onSelect={() => void change({ op: 'preview', projectId: preview ? null : member.projectId })}><Eye aria-hidden />{preview ? 'No default preview' : 'Preview this by default'}</DropdownMenuItem>
                      <DropdownMenuItem onSelect={() => void change({ op: 'remove', projectId: member.projectId })}><X aria-hidden />Remove from group</DropdownMenuItem>
                    </MoreMenu>
                  </div>
                </li>
              );
            })}
          </ol>
        )}
        <p className="mt-2 text-xs text-muted-foreground">Order is the order repositories are listed in; services start by their dependencies. Removing a repository from the group never touches its folder.</p>
      </Section>

      {group.members.length > 0 ? <TestExplorer repositories={group.members.map(member => ({ id: member.projectId, name: member.name }))} /> : null}

      <Section title="Add a repository" id="group-add-heading">
        <div className="flex flex-wrap items-center gap-2">
          {available.length > 0 ? (
            <>
              <Select aria-label="Registered Personal repository" value={adding} onChange={event => setAdding(event.target.value)} className="h-8 w-auto max-w-72">
                {available.map(project => <option key={project.id} value={project.id}>{project.name}</option>)}
              </Select>
              <Button type="button" size="sm" variant="outline" disabled={busy || !adding} onClick={() => void change({ op: 'add', projectId: adding })}><Plus aria-hidden />Add to group</Button>
              <span className="text-xs text-muted-foreground">or</span>
            </>
          ) : <span className="text-sm text-muted-foreground">Every Personal repository is already in a group.</span>}
          <AddProjectButton variant="ghost" label="Register a new folder…" />
        </div>
      </Section>

      <Dialog
        open={renaming !== null}
        onClose={() => setRenaming(null)}
        title="Rename group"
        footer={(
          <>
            <Button type="button" variant="ghost" onClick={() => setRenaming(null)}>Cancel</Button>
            <Button type="button" disabled={busy || !renaming?.trim()} onClick={() => void change({ op: 'rename', name: renaming }).then(ok => { if (ok) setRenaming(null); })}>Rename</Button>
          </>
        )}
      >
        <Field label="Name" htmlFor="group-rename">
          <TextInput id="group-rename" value={renaming ?? ''} maxLength={80} onChange={event => setRenaming(event.target.value)} autoFocus />
        </Field>
      </Dialog>
    </div>
  );
}
