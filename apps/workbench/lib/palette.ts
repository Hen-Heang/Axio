import type { SettingsSection } from '@/lib/settings-sections';

/*
 * The command palette's entries and search. Pure and local: the index comes from
 * /api/palette when the palette opens, the commands are fixed here, and searching
 * never asks any other host. Shared by the palette and its unit tests.
 */

export interface PaletteIndex {
  projects: { id: string; name: string }[];
  tasks: { id: string; title: string; projectName: string; status: string; phase: string; updatedAt: string }[];
  sessions: { id: string; taskId: string; taskTitle: string; label: string; status: string; updatedAt: string }[];
  templates: { id: string; title: string; phase: string; builtIn: boolean }[];
  /** Work mode only: the person's TRDs, from local records (never fetched from WE-ADP here). */
  trds?: { key: string; externalId: string; title: string; status: string | null; workspace: string | null }[];
  /** Workflow commands (`/ax-task` …) from the harness catalog. Choosing one only opens Home with it typed. */
  workflows?: { id: string; label: string; summary: string }[];
  /** The mode the index was read for, so the palette offers the switch to the other one. */
  mode?: 'work' | 'personal';
}

export const GROUPS = ['Commands', 'TRDs', 'Projects', 'Tasks', 'Sessions', 'Templates', 'Settings', 'Engineering'] as const;
export type PaletteGroup = (typeof GROUPS)[number];

/** Actions that change only this browser's display, never a record. */
export type PaletteAction = 'add-project' | 'new-session' | 'open-settings' | 'theme-system' | 'theme-light' | 'theme-dark' | 'toggle-sidebar' | 'toggle-task-panel' | 'view-agent' | 'view-terminal' | 'view-changes' | 'view-verify' | 'mode-work' | 'mode-personal';

export interface PaletteEntry {
  id: string;
  group: PaletteGroup;
  label: string;
  /** Shown after the label, and searched. */
  detail?: string;
  /** Searched, not shown. */
  keywords?: string;
  /** Opens a screen. A command that would start or change something only opens the screen where that is confirmed. */
  href?: string;
  action?: PaletteAction;
  /** For open-settings: the section to open on. */
  section?: SettingsSection;
  /** Recency, for ordering within a group. */
  at?: string;
}

export interface EngineeringLink {
  section: string;
  label: string;
  href: string;
}

export function paletteEntries(index: PaletteIndex | null, engineering: readonly EngineeringLink[], options: { onTaskPage: boolean }): PaletteEntry[] {
  const entries: PaletteEntry[] = [
    { id: 'cmd:new-session', group: 'Commands', label: 'New session', detail: 'Describe a task on Home and start it (Alt+N)', keywords: 'start create compose task new task', action: 'new-session', href: '/?new=1' },
    { id: 'cmd:add-project', group: 'Commands', label: 'Add project', detail: 'A local folder, by its path', keywords: 'register new repository folder directory open', action: 'add-project' },
    { id: 'cmd:home', group: 'Commands', label: 'Go to Home', href: '/' },
    { id: 'cmd:running', group: 'Commands', label: 'Go to Running', detail: 'Services and commands Axio started', keywords: 'services dev server stop logs preview port processes', href: '/running' },
    { id: 'cmd:terminals', group: 'Commands', label: 'Open Terminal', detail: 'Full-size terminals for a task (Ctrl+`)', keywords: 'terminal shell powershell console sessions workspace', href: '/terminals' },
    { id: 'cmd:tasks', group: 'Commands', label: 'Go to Tasks', detail: 'Every task, in all projects', keywords: 'list all', href: '/tasks' },
    { id: 'cmd:projects', group: 'Commands', label: 'Go to Projects', detail: 'Manage projects', keywords: 'repositories switch', href: '/projects' },
    { id: 'cmd:sessions', group: 'Commands', label: 'Go to History', detail: 'Past AI conversations', keywords: 'conversations ai sessions', href: '/sessions' },
    { id: 'cmd:prompts', group: 'Commands', label: 'Go to Prompt Library', keywords: 'templates', href: '/prompts' },
    { id: 'cmd:sidebar', group: 'Commands', label: 'Toggle sidebar', detail: 'Collapse or expand the navigation', keywords: 'collapse expand rail', action: 'toggle-sidebar' },
    ...(options.onTaskPage
      ? [
        { id: 'cmd:task-panel', group: 'Commands', label: 'Toggle task details', detail: 'Show or hide the requirement, review and context', keywords: 'inspector side panel drawer details requirement review context', action: 'toggle-task-panel' } satisfies PaletteEntry,
        // Switching view changes the layout only: the session, its drafts and the project stay as they are.
        { id: 'cmd:view-agent', group: 'Commands', label: 'View: Agent', detail: 'The conversation and the composer', keywords: 'workspace mode chat session conversation', action: 'view-agent' } satisfies PaletteEntry,
        { id: 'cmd:view-terminal', group: 'Commands', label: 'View: Terminal', detail: 'This task’s terminals', keywords: 'workspace mode shell console', action: 'view-terminal' } satisfies PaletteEntry,
        { id: 'cmd:view-changes', group: 'Commands', label: 'View: Changes', detail: 'Changed files and diffs', keywords: 'workspace mode diff files code git', action: 'view-changes' } satisfies PaletteEntry,
        { id: 'cmd:view-verify', group: 'Commands', label: 'View: Verify', detail: 'Acceptance checks, evidence and handoff', keywords: 'workspace mode project checks quality gates tests evidence review acceptance', action: 'view-verify' } satisfies PaletteEntry,
      ]
      : []),
    { id: 'set:settings', group: 'Settings', label: 'Open Settings', detail: 'Over the current screen (Ctrl+,)', keywords: 'preferences configuration', action: 'open-settings', section: 'general' },
    { id: 'set:terminal', group: 'Settings', label: 'Settings: Terminal', detail: 'Font, size, cursor, colours, scrollback', keywords: 'font size line height cursor theme padding xterm', action: 'open-settings', section: 'terminal' },
    { id: 'set:appearance', group: 'Settings', label: 'Settings: Appearance', detail: 'Theme and sidebar', keywords: 'theme dark light', action: 'open-settings', section: 'appearance' },
    { id: 'set:providers', group: 'Settings', label: 'Settings: AI Providers', detail: 'Claude Code on or off', keywords: 'claude code provider assistant', action: 'open-settings', section: 'providers' },
    { id: 'set:shortcuts', group: 'Settings', label: 'Settings: Shortcuts', keywords: 'keyboard keys', action: 'open-settings', section: 'shortcuts' },
    { id: 'set:theme-system', group: 'Settings', label: 'Theme: System', keywords: 'appearance', action: 'theme-system' },
    { id: 'set:theme-light', group: 'Settings', label: 'Theme: Light', keywords: 'appearance', action: 'theme-light' },
    { id: 'set:theme-dark', group: 'Settings', label: 'Theme: Dark', keywords: 'appearance', action: 'theme-dark' },
    ...engineering.map(link => ({
      id: `eng:${link.href}`, group: 'Engineering' as const, label: link.label === link.section ? link.section : `${link.section}: ${link.label}`,
      keywords: 'reference harness', href: link.href,
    })),
  ];
  if (!index) return entries;
  if (index.mode) {
    const other = index.mode === 'work' ? 'personal' : 'work';
    entries.push({ id: `cmd:mode-${other}`, group: 'Commands', label: other === 'work' ? 'Switch to Work' : 'Switch to Personal', detail: other === 'work' ? 'TRDs and company projects' : 'Your own projects', keywords: 'mode workspace context switch company personal work', action: other === 'work' ? 'mode-work' : 'mode-personal' });
  }
  for (const workflow of index.workflows ?? []) {
    entries.push({
      id: `workflow:${workflow.id}`, group: 'Commands', label: `Workflow: ${workflow.label}`, detail: `/${workflow.id} · opens Home with it typed`,
      keywords: `${workflow.id} workflow slash ${workflow.summary}`, href: `/?new=1&workflow=${encodeURIComponent(workflow.id)}`,
    });
  }
  for (const trd of index.trds ?? []) {
    // A TRD with a workspace resumes it; otherwise its requirements open.
    entries.push({ id: `trd:${trd.key}`, group: 'TRDs', label: trd.title, detail: `${trd.externalId}${trd.status ? ` · ${trd.status}` : ''}${trd.workspace ? ' · resume workspace' : ''}`, keywords: `${trd.externalId} trd requirement`, href: trd.workspace ? `/tasks/${trd.workspace}` : `/work/${trd.key}` });
    if (trd.workspace) entries.push({ id: `trd-req:${trd.key}`, group: 'TRDs', label: `Requirements: ${trd.title}`, detail: trd.externalId, keywords: `${trd.externalId} trd view requirements acceptance criteria`, href: `/work/${trd.key}` });
  }
  for (const project of index.projects) {
    entries.push({ id: `project:${project.id}`, group: 'Projects', label: project.name, detail: 'Switch project', keywords: 'switch open', href: `/projects/${project.id}` });
    // Opens the project's actions, where the exact command is shown and confirmed; nothing runs from here.
    entries.push({ id: `project-run:${project.id}`, group: 'Projects', label: `Run or test ${project.name}`, detail: 'Project actions', keywords: 'run start dev server test build lint preview stop', href: `/projects/${project.id}#actions` });
  }
  for (const task of index.tasks) {
    entries.push({
      id: `task:${task.id}`, group: 'Tasks', label: task.title,
      detail: `${task.projectName} · ${task.status === 'open' ? task.phase : task.status}`, keywords: task.status, href: `/tasks/${task.id}`, at: task.updatedAt,
    });
  }
  for (const session of index.sessions) {
    entries.push({
      id: `session:${session.id}`, group: 'Sessions', label: session.taskTitle, detail: `${session.label} · ${session.status}`,
      href: `/tasks/${session.taskId}?session=${session.id}`, at: session.updatedAt,
    });
  }
  for (const template of index.templates) {
    entries.push({
      id: `template:${template.id}`, group: 'Templates', label: `Use template: ${template.title}`,
      detail: `${template.phase} · ${template.builtIn ? 'built-in' : 'yours'} · opens Home with it chosen`, keywords: template.id, href: `/?template=${encodeURIComponent(template.id)}`,
    });
  }
  return entries;
}

export interface PaletteSection {
  group: PaletteGroup;
  entries: PaletteEntry[];
}

const PER_GROUP = 6;
const RECENT = 5;

/** Lower case with punctuation as spaces, so "Use template: Debug" starts with "use template debug". */
function plain(text: string): string {
  return text.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
}

function score(entry: PaletteEntry, words: string[]): number {
  const label = plain(entry.label);
  const all = `${entry.label} ${entry.detail ?? ''} ${entry.keywords ?? ''}`.toLowerCase();
  if (!words.every(word => all.includes(word))) return 0;
  const phrase = plain(words.join(' '));
  if (label.startsWith(phrase)) return 4;
  if (label.split(' ').some(part => part.startsWith(plain(words[0]!)))) return 3;
  if (label.includes(phrase)) return 2;
  return 1;
}

/**
 * Grouped results. Without a query: the commands, then the most recent tasks and
 * sessions, in the fixed group order. With one: every word must appear; within a group
 * the best matches come first, then the most recent, and the group holding the best
 * match comes first, so Enter opens what the person typed rather than whatever group
 * happens to be listed earlier.
 */
export function searchPalette(entries: readonly PaletteEntry[], query: string): PaletteSection[] {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  const byRecency = (a: PaletteEntry, b: PaletteEntry) => (b.at ?? '').localeCompare(a.at ?? '');
  const sections: (PaletteSection & { best: number; order: number })[] = [];
  for (const group of GROUPS) {
    const members = entries.filter(entry => entry.group === group);
    let chosen: PaletteEntry[];
    let best = 0;
    if (words.length === 0) {
      if (group === 'Commands') chosen = members;
      else if (group === 'Sessions' || group === 'Tasks') chosen = [...members].sort(byRecency).slice(0, RECENT);
      else chosen = [];
    } else {
      const scored = members
        .map(entry => ({ entry, score: score(entry, words) }))
        .filter(item => item.score > 0)
        .sort((a, b) => b.score - a.score || byRecency(a.entry, b.entry))
        .slice(0, PER_GROUP);
      best = scored[0]?.score ?? 0;
      chosen = scored.map(item => item.entry);
    }
    if (chosen.length) sections.push({ group, entries: chosen, best, order: GROUPS.indexOf(group) });
  }
  return sections
    .sort((a, b) => b.best - a.best || a.order - b.order)
    .map(({ group, entries: chosen }) => ({ group, entries: chosen }));
}
