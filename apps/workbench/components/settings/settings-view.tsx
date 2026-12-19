'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useEffect, useId, useRef, useState, type KeyboardEvent, type RefObject } from 'react';
import {
  PlugZap,
  Bot, Info, Keyboard, Monitor, Moon, Palette, RotateCcw, SlidersHorizontal, SquareTerminal, Sun, X, type LucideIcon,
} from 'lucide-react';
import { Button } from '@ax-harness/reference/components/ui/button';
import { cn } from '@ax-harness/reference/lib/utils';
import { CopyButton } from '@/components/copy-button';
import { FormError, TextInput } from '@/components/fields';
import {
  clearPreference, CONTEXT_KEY, INSPECTOR_TAB_KEY, INSPECTOR_WIDTH_KEY, setPreference, SIDEBAR_KEY, THEME_KEY, TREE_KEY, usePreference,
  type ThemePreference,
} from '@/components/shell/preferences';
import { setTheme } from '@/components/shell/theme-toggle';
import { get, send } from '@/lib/client/api';
import type { ProviderStatus } from '@/lib/client/types';
import { t } from '@/lib/i18n';
import {
  CURSOR_STYLES, DEFAULT_TERMINAL_SETTINGS, fontStack, LIMITS, parseTerminalSettings, sameTerminalSettings, SCROLLBACK_OPTIONS,
  serializeTerminalSettings, TERMINAL_FONTS, TERMINAL_SETTINGS_KEY, TERMINAL_THEMES, terminalTheme, type TerminalSettings,
} from '@/lib/terminal-settings';
import { SETTINGS_SECTION_IDS, SETTINGS_SECTION_LABEL, type SettingsSection } from '@/lib/settings-sections';
import { WORKSPACE_VIEWS } from '@/lib/workspace-view';
import packageJson from '../../package.json';
import { ConnectionsSection } from './connections-section';
import { COMPACT_SELECT, Segmented, SettingRow, SettingsGroup, Switch } from './settings-controls';
import { useMode } from '@/components/shell/mode-switch';

/*
 * Settings: one view, shown as a dialog over the current screen (Ctrl+, or the sidebar)
 * and as the page at /settings, which keeps direct links and ?section= deep links.
 *
 * Only settings that do something are listed. Everything here is a per-browser display
 * preference, except Claude Code's switch, which is the one stored setting and changes
 * through the same token- and origin-checked route as before.
 */

const ICONS: Record<SettingsSection, LucideIcon> = {
  general: SlidersHorizontal, appearance: Palette, connections: PlugZap, terminal: SquareTerminal, providers: Bot, shortcuts: Keyboard, about: Info,
};
const SETTINGS_SECTIONS = SETTINGS_SECTION_IDS.map(id => ({ id, label: SETTINGS_SECTION_LABEL[id], Icon: ICONS[id] }));

/** Every keyboard shortcut the workbench has, in one place. */
const SHORTCUTS: { keys: string; action: string }[] = [
  { keys: '⌘K / Ctrl+K', action: t('shortcuts.palette') },
  { keys: '⌘, / Ctrl+,', action: t('shortcuts.settings') },
  { keys: 'Alt+N', action: t('shortcuts.newSession') },
  { keys: '⌘ / Ctrl + Enter', action: t('shortcuts.send') },
  { keys: 'Alt+1 / Alt+2 / Alt+3 (⌥ on a Mac)', action: t('shortcuts.views') },
  { keys: '⌘F / Ctrl+F', action: t('shortcuts.findInConversation') },
  { keys: 'Ctrl+`', action: t('shortcuts.terminal') },
  { keys: 'Alt+1 to Alt+4', action: t('shortcuts.terminalSessions') },
  { keys: '← → Home End', action: t('shortcuts.tabs') },
  { keys: '← → (Shift for larger steps)', action: t('shortcuts.resize') },
  { keys: 'Esc', action: t('shortcuts.escape') },
];

/* ---------------------------------------------------------------- General */

const LAYOUT_KEYS = [
  SIDEBAR_KEY, CONTEXT_KEY, INSPECTOR_WIDTH_KEY, TREE_KEY,
  ...WORKSPACE_VIEWS.map(view => (view === 'agent' ? INSPECTOR_TAB_KEY : `${INSPECTOR_TAB_KEY}:${view}`)),
];

/**
 * Where approving an idea's plan may create a new project folder. Personal only: the
 * server refuses it in Work mode, and a folder overlapping Work is refused.
 */
function ProjectsFolderRow() {
  const [root, setRoot] = useState<string | null | undefined>(undefined);
  const [draft, setDraft] = useState('');
  const [editing, setEditing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    void get<{ settings: { projectsRoot: string | null } }>('/api/personal/projects-root').then(reply => {
      if (reply.ok) { setRoot(reply.data.settings.projectsRoot); setDraft(reply.data.settings.projectsRoot ?? ''); }
      else setRoot(null);
    });
  }, []);
  async function save() {
    setBusy(true);
    setError(null);
    const reply = await send<{ settings: { projectsRoot: string | null } }>('PUT', '/api/personal/projects-root', { projectsRoot: draft });
    setBusy(false);
    if (!reply.ok) { setError(reply.error); return; }
    setRoot(reply.data.settings.projectsRoot);
    setEditing(false);
  }
  return (
    <SettingRow
      label="Personal projects folder"
      description={root === undefined ? 'Loading…' : root ? <span className="font-mono break-all">{root}</span> : 'Not chosen yet'}
      help="Approving an idea’s plan creates one new, empty folder here. Never a Work folder; Axio never writes into an existing project."
    >
      {editing ? (
        <span className="grid w-full max-w-96 gap-1">
          <span className="flex gap-1">
            <TextInput aria-label="Personal projects folder" value={draft} onChange={event => setDraft(event.target.value)} placeholder="/Users/you/Projects" className="h-8 font-mono text-xs" />
            <Button type="button" size="sm" onClick={() => void save()} disabled={busy || !draft.trim()}>Save</Button>
            <Button type="button" size="sm" variant="ghost" onClick={() => { setEditing(false); setError(null); }}>Cancel</Button>
          </span>
          <FormError message={error} />
        </span>
      ) : (
        <Button type="button" variant="outline" size="sm" onClick={() => setEditing(true)} disabled={root === undefined}>{root ? 'Change' : 'Choose'}</Button>
      )}
    </SettingRow>
  );
}

function GeneralSection({ home, personal }: { home: string | null; personal: boolean }) {
  const [reset, setReset] = useState(false);
  function resetLayout() {
    for (const key of LAYOUT_KEYS) clearPreference(key);
    const root = document.documentElement;
    delete root.dataset['sidebar'];
    if (document.cookie.includes('axio_mode=work')) delete root.dataset['context'];
    else root.dataset['context'] = 'closed';
    root.style.removeProperty('--inspector-width');
    setReset(true);
  }
  return (
    <SettingsGroup>
      <SettingRow label="Records" description={home ? <span className="font-mono break-all">{home}</span> : 'Loading…'} help="Tasks, sessions and settings are kept here, outside every repository. Nothing is sent anywhere.">
        {home ? <CopyButton value={home} label="Copy records location" /> : null}
      </SettingRow>
      <SettingRow
        label="Layout"
        description={reset ? 'Layout reset. Drafts, theme and records were not changed.' : 'Sidebar, task panel width and tabs, and open project rows'}
        help="These are remembered in this browser only. Resetting leaves the theme, terminal settings, every unsent draft and all records alone."
      >
        <Button type="button" variant="outline" size="sm" onClick={resetLayout}>
          <RotateCcw className="size-3.5" aria-hidden />Reset layout
        </Button>
      </SettingRow>
      {personal ? <ProjectsFolderRow /> : null}
      <p role="status" aria-live="polite" className="sr-only">{reset ? 'Layout reset.' : ''}</p>
    </SettingsGroup>
  );
}

/* ------------------------------------------------------------- Appearance */

const THEMES: { value: ThemePreference; label: string; Icon: LucideIcon }[] = [
  { value: 'system', label: 'System', Icon: Monitor },
  { value: 'light', label: 'Light', Icon: Sun },
  { value: 'dark', label: 'Dark', Icon: Moon },
];

function AppearanceSection() {
  const stored = usePreference(THEME_KEY);
  const theme: ThemePreference = stored === 'light' || stored === 'dark' ? stored : 'system';
  const collapsed = usePreference(SIDEBAR_KEY) === 'collapsed';
  function setCollapsed(next: boolean) {
    setPreference(SIDEBAR_KEY, next ? 'collapsed' : 'expanded');
    if (next) document.documentElement.dataset['sidebar'] = 'collapsed';
    else delete document.documentElement.dataset['sidebar'];
  }
  return (
    <SettingsGroup>
      <SettingRow label="Theme" description="System follows your operating system">
        <Segmented label="Theme" value={theme} options={THEMES} onChange={setTheme} />
      </SettingRow>
      <SettingRow label="Compact sidebar" description="Icons only, from 1024 px wide">
        <Switch checked={collapsed} onChange={setCollapsed} label="Compact sidebar" />
      </SettingRow>
    </SettingsGroup>
  );
}

/* --------------------------------------------------------------- Terminal */

function TerminalSection({ draft, setDraft }: { draft: TerminalSettings; setDraft: (next: TerminalSettings) => void }) {
  const ids = { font: useId(), size: useId(), line: useId(), cursor: useId(), theme: useId(), scroll: useId(), padding: useId() };
  const change = <K extends keyof TerminalSettings>(key: K, value: TerminalSettings[K]) => setDraft({ ...draft, [key]: value });
  const range = (limits: { min: number; max: number; step: number }) => {
    const values: number[] = [];
    for (let value = limits.min; value <= limits.max + 1e-9; value += limits.step) values.push(Math.round(value * 10) / 10);
    return values;
  };
  const palette = terminalTheme(draft.theme).palette;
  return (
    <div className="grid gap-4">
      <div
        aria-label="Preview"
        role="img"
        className="overflow-hidden rounded-md border font-mono"
        style={{ background: palette.background, color: palette.foreground, fontFamily: fontStack(draft.font), fontSize: draft.fontSize, lineHeight: draft.lineHeight, padding: draft.padding }}
      >
        <div><span style={{ color: palette.green }}>PS</span> <span style={{ color: palette.blue }}>C:\work\orders</span>&gt; git status</div>
        <div style={{ color: palette.red }}>modified:   src/main/java/OrderService.java</div>
        <div>
          <span style={{ color: palette.green }}>PS</span> <span style={{ color: palette.blue }}>C:\work\orders</span>&gt;{' '}
          <span
            className="inline-block align-middle"
            style={{
              background: draft.cursorStyle === 'block' ? palette.cursor : 'transparent',
              width: draft.cursorStyle === 'bar' ? 2 : '0.6em',
              height: draft.cursorStyle === 'underline' ? 2 : '1.1em',
              borderLeft: draft.cursorStyle === 'bar' ? `2px solid ${palette.cursor}` : undefined,
              borderBottom: draft.cursorStyle === 'underline' ? `2px solid ${palette.cursor}` : undefined,
            }}
          />
        </div>
      </div>

      <SettingsGroup title="Text">
        <SettingRow label="Font" htmlFor={ids.font} help="Fonts are not downloaded. If the chosen font is not installed, the next installed one in its list is used, ending with your system’s monospace.">
          <select id={ids.font} className={COMPACT_SELECT} value={draft.font} onChange={event => change('font', event.target.value as TerminalSettings['font'])}>
            {TERMINAL_FONTS.map(font => <option key={font.id} value={font.id}>{font.label}</option>)}
          </select>
        </SettingRow>
        <SettingRow label="Font size" htmlFor={ids.size}>
          <select id={ids.size} className={COMPACT_SELECT} value={draft.fontSize} onChange={event => change('fontSize', Number(event.target.value))}>
            {range(LIMITS.fontSize).map(size => <option key={size} value={size}>{size} px</option>)}
          </select>
        </SettingRow>
        <SettingRow label="Line height" htmlFor={ids.line}>
          <select id={ids.line} className={COMPACT_SELECT} value={draft.lineHeight} onChange={event => change('lineHeight', Number(event.target.value))}>
            {range(LIMITS.lineHeight).map(value => <option key={value} value={value}>{value.toFixed(1)}</option>)}
          </select>
        </SettingRow>
      </SettingsGroup>

      <SettingsGroup title="Cursor">
        <SettingRow label="Cursor style" htmlFor={ids.cursor}>
          <select id={ids.cursor} className={COMPACT_SELECT} value={draft.cursorStyle} onChange={event => change('cursorStyle', event.target.value as TerminalSettings['cursorStyle'])}>
            {CURSOR_STYLES.map(style => <option key={style} value={style}>{style[0]!.toUpperCase() + style.slice(1)}</option>)}
          </select>
        </SettingRow>
        <SettingRow label="Cursor blinking">
          <Switch checked={draft.cursorBlink} onChange={value => change('cursorBlink', value)} label="Cursor blinking" />
        </SettingRow>
      </SettingsGroup>

      <SettingsGroup title="Window">
        <SettingRow label="Terminal theme" htmlFor={ids.theme} description="Independent of the app theme">
          <select id={ids.theme} className={COMPACT_SELECT} value={draft.theme} onChange={event => change('theme', event.target.value as TerminalSettings['theme'])}>
            {TERMINAL_THEMES.map(theme => <option key={theme.id} value={theme.id}>{theme.label}</option>)}
          </select>
        </SettingRow>
        <SettingRow label="Padding" htmlFor={ids.padding}>
          <select id={ids.padding} className={COMPACT_SELECT} value={draft.padding} onChange={event => change('padding', Number(event.target.value))}>
            {range(LIMITS.padding).map(value => <option key={value} value={value}>{value} px</option>)}
          </select>
        </SettingRow>
        <SettingRow label="Scrollback" htmlFor={ids.scroll} help="Lines each terminal keeps on screen to scroll back through. Axio separately keeps recent output in memory for redrawing after a reload; it is never written to disk.">
          <select id={ids.scroll} className={COMPACT_SELECT} value={draft.scrollback} onChange={event => change('scrollback', Number(event.target.value))}>
            {SCROLLBACK_OPTIONS.map(value => <option key={value} value={value}>{value.toLocaleString('en')} lines</option>)}
          </select>
        </SettingRow>
      </SettingsGroup>
    </div>
  );
}

/* ----------------------------------------------------------- AI providers */

function ProvidersSection({ status, setStatus }: { status: ProviderStatus | null; setStatus: (next: ProviderStatus) => void }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  if (!status) return <p className="text-sm text-muted-foreground" aria-live="polite">Checking Claude Code…</p>;
  const claude = status.claudeCode;

  async function toggle(next: boolean) {
    setBusy(true);
    setError(null);
    const result = await send<{ settings: { claudeCode: { enabled: boolean } } }>('PUT', '/api/settings', { claudeCodeEnabled: next });
    setBusy(false);
    if (!result.ok) {
      setError(result.error);
      return;
    }
    setStatus({ ...status!, claudeCode: { ...claude, enabled: result.data.settings.claudeCode.enabled } });
    router.refresh();
  }

  async function recheck() {
    setBusy(true);
    setError(null);
    const result = await get<{ claudeCode: ProviderStatus['claudeCode']; running: string | null }>('/api/providers?fresh=1');
    setBusy(false);
    if (result.ok) setStatus({ claudeCode: result.data.claudeCode, running: result.data.running });
    else setError(result.error);
  }

  return (
    <div className="grid gap-3">
      <SettingsGroup>
        <SettingRow
          label="Claude Code"
          description={`${claude.available ? `Installed, version ${claude.version}` : claude.reason ?? 'Not available'} · ${claude.enabled ? 'On' : 'Off'}`}
          help={(
            <>
              <p>When this is on, starting a session runs <em>your own installed</em> <code className="font-mono">claude</code> program in the task’s project folder, as you, on the login you already set up in Claude Code. Axio:</p>
              <ul className="list-disc pl-4">
                <li>gives it only the Read, Grep and Glob tools and no MCP servers, in plan mode: it may read and search the project, but cannot run commands or change files;</li>
                <li>sends your prompt on standard input and records what it prints;</li>
                <li>never reads, copies or forwards Claude Code’s credentials or transcript files, and withholds API keys from it;</li>
                <li>runs one session at a time, only when you press a button, never in a loop.</li>
              </ul>
            </>
          )}
        >
          <Button type="button" variant="ghost" size="sm" onClick={() => void recheck()} disabled={busy}>Check again</Button>
          <Button type="button" size="sm" variant={claude.enabled ? 'outline' : 'default'} onClick={() => void toggle(!claude.enabled)} disabled={busy || (!claude.available && !claude.enabled)}>
            {claude.enabled ? 'Turn Claude Code off' : 'Turn Claude Code on'}
          </Button>
        </SettingRow>
        <SettingRow label="Manual" description="Always available: copy a prompt to any assistant and paste its reply back">
          <span className="text-xs text-muted-foreground">On</span>
        </SettingRow>
      </SettingsGroup>
      {/* Kept in view, not behind help: it is what a person accepts by switching Claude Code on. */}
      <p className="rounded-md border border-amber-500/40 bg-amber-500/10 p-2.5 text-xs">
        Terms: Anthropic’s documentation permits you to sign in to the unmodified Claude Code program with your own subscription, and forbids third parties from offering Claude login or routing plan credentials on behalf of their users. It does not say either way whether a personal tool you run for yourself may start that program for you. Turn this on only if you accept that uncertainty; manual sessions work without it.
      </p>
      <FormError message={error} />
    </div>
  );
}

/* --------------------------------------------------------- Shortcuts, About */

function ShortcutsSection() {
  return (
    <dl className="divide-y rounded-lg border text-sm">
      {SHORTCUTS.map(shortcut => (
        <div key={shortcut.keys} className="grid grid-cols-1 gap-1 px-3 py-2 sm:grid-cols-[12rem_minmax(0,1fr)] sm:gap-3">
          <dt><kbd className="font-mono text-xs">{shortcut.keys}</kbd></dt>
          <dd className="text-muted-foreground">{shortcut.action}</dd>
        </div>
      ))}
    </dl>
  );
}

function AboutSection({ onNavigate }: { onNavigate?: () => void }) {
  return (
    <SettingsGroup>
      <SettingRow label="Axio" description={`Version ${packageJson.version} · Experimental`}>{null}</SettingRow>
      <SettingRow label="Local only" description="Serves 127.0.0.1, is never deployed, and starts an AI client only when you click">{null}</SettingRow>
      <SettingRow label="Engineering reference" description="Profiles, roles, skills, policies and quality gates">
        <Link href="/engineering" {...(onNavigate ? { onClick: onNavigate } : {})} className="rounded-sm text-sm font-medium underline-offset-4 outline-none hover:underline focus-visible:ring-2 focus-visible:ring-ring">Open</Link>
      </SettingRow>
    </SettingsGroup>
  );
}

/* ------------------------------------------------------------------- View */

export interface SettingsViewProps {
  mode: 'dialog' | 'page';
  initialSection: SettingsSection;
  /** Present in the dialog: closes it once nothing is left unsaved. */
  onClose?: () => void;
  /** The dialog asks here before closing on Escape or a click outside. */
  closeRequestRef?: RefObject<(() => void) | null>;
  initialStatus?: ProviderStatus | null;
  initialHome?: string | null;
  /** The page keeps the address in step with the section, so it can be linked to. */
  onSectionChange?: (section: SettingsSection) => void;
}

export function SettingsView({ mode, initialSection, onClose, closeRequestRef, initialStatus = null, initialHome = null, onSectionChange }: SettingsViewProps) {
  // Connections holds the company WE-ADP source: Work mode only.
  const context = useMode();
  const sectionList = SETTINGS_SECTIONS.filter(item => item.id !== 'connections' || context === 'work');
  const [chosenSection, setSection] = useState<SettingsSection>(initialSection);
  const section: SettingsSection = sectionList.some(item => item.id === chosenSection) ? chosenSection : 'general';
  const [status, setStatus] = useState<ProviderStatus | null>(initialStatus);
  const [home, setHome] = useState<string | null>(initialHome);
  const storedTerminal = parseTerminalSettings(usePreference(TERMINAL_SETTINGS_KEY));
  const [draft, setDraft] = useState<TerminalSettings | null>(null);
  const [confirming, setConfirming] = useState(false);
  const [saved, setSaved] = useState(false);
  const tabs = useRef<(HTMLButtonElement | null)[]>([]);
  const base = useId();
  const current = draft ?? storedTerminal;
  const dirty = draft !== null && !sameTerminalSettings(draft, storedTerminal);

  useEffect(() => {
    let cancelled = false;
    if (!initialStatus) {
      void get<{ claudeCode: ProviderStatus['claudeCode']; running: string | null }>('/api/providers').then(reply => {
        if (!cancelled && reply.ok) setStatus({ claudeCode: reply.data.claudeCode, running: reply.data.running });
      });
    }
    if (!initialHome) {
      void get<{ home: string }>('/api/settings').then(reply => {
        if (!cancelled && reply.ok) setHome(reply.data.home);
      });
    }
    return () => { cancelled = true; };
  }, [initialStatus, initialHome]);

  function choose(next: SettingsSection, focus = false) {
    setSection(next);
    onSectionChange?.(next);
    if (focus) tabs.current[sectionList.findIndex(item => item.id === next)]?.focus();
  }

  function onTabKey(event: KeyboardEvent<HTMLButtonElement>, index: number) {
    const last = sectionList.length - 1;
    const target = event.key === 'ArrowDown' || event.key === 'ArrowRight' ? (index === last ? 0 : index + 1)
      : event.key === 'ArrowUp' || event.key === 'ArrowLeft' ? (index === 0 ? last : index - 1)
        : event.key === 'Home' ? 0 : event.key === 'End' ? last : null;
    if (target === null) return;
    event.preventDefault();
    choose(sectionList[target]!.id, true);
  }

  function save() {
    if (!draft) return;
    setPreference(TERMINAL_SETTINGS_KEY, serializeTerminalSettings(draft));
    setDraft(null);
    setSaved(true);
  }

  function discard() {
    setDraft(null);
    setConfirming(false);
  }

  function attemptClose() {
    if (dirty) {
      setConfirming(true);
      setSection('terminal');
      return;
    }
    onClose?.();
  }

  useEffect(() => {
    if (!closeRequestRef) return;
    closeRequestRef.current = attemptClose;
    return () => { closeRequestRef.current = null; };
  });

  const active = sectionList.find(item => item.id === section)!;
  const panelId = `${base}-panel`;
  const Heading = mode === 'dialog' ? 'h2' : 'h1';

  return (
    <div className="flex h-full min-h-0 flex-col md:flex-row">
      <div className="flex shrink-0 flex-col border-b bg-muted/40 md:w-[190px] md:border-r md:border-b-0">
        <div className="flex h-12 items-center justify-between gap-2 px-4">
          <Heading id={`${base}-title`} className="text-sm font-semibold">Settings</Heading>
          {mode === 'dialog' ? (
            <button type="button" onClick={attemptClose} aria-label="Close settings" title="Close (Esc)" className="grid size-8 place-items-center rounded-md text-muted-foreground outline-none hover:bg-muted hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring md:hidden">
              <X className="size-4" aria-hidden />
            </button>
          ) : null}
        </div>
        <div role="tablist" aria-label="Settings sections" aria-orientation="vertical" className="flex gap-0.5 overflow-x-auto px-2 pb-2 md:flex-col md:overflow-visible">
          {sectionList.map((item, index) => (
            <button
              key={item.id}
              ref={element => { tabs.current[index] = element; }}
              type="button"
              role="tab"
              id={`${base}-tab-${item.id}`}
              aria-selected={item.id === section}
              aria-controls={panelId}
              tabIndex={item.id === section ? 0 : -1}
              onClick={() => choose(item.id)}
              onKeyDown={event => onTabKey(event, index)}
              className={cn(
                'flex h-8 shrink-0 items-center gap-2 rounded-md px-2 text-sm whitespace-nowrap outline-none transition-colors focus-visible:ring-2 focus-visible:ring-ring',
                item.id === section ? 'bg-background font-medium text-foreground shadow-xs' : 'text-muted-foreground hover:bg-muted hover:text-foreground',
              )}
            >
              <item.Icon className="size-4 shrink-0" aria-hidden />
              {item.label}
              {item.id === 'terminal' && dirty ? <span className="size-1.5 rounded-full bg-primary" aria-label="unsaved changes" /> : null}
            </button>
          ))}
        </div>
      </div>

      <div className="flex min-h-0 min-w-0 flex-1 flex-col">
        <div className="hidden h-12 shrink-0 items-center justify-between gap-2 border-b px-5 md:flex">
          <h3 className="text-sm font-semibold">{active.label}</h3>
          {mode === 'dialog' ? (
            <button type="button" onClick={attemptClose} aria-label="Close settings" title="Close (Esc)" className="grid size-8 place-items-center rounded-md text-muted-foreground outline-none hover:bg-muted hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring">
              <X className="size-4" aria-hidden />
            </button>
          ) : null}
        </div>
        <div id={panelId} role="tabpanel" aria-labelledby={`${base}-tab-${section}`} tabIndex={0} className="min-h-0 flex-1 overflow-y-auto px-4 py-4 outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset md:px-5">
          {section === 'general' ? <GeneralSection home={home} personal={context === 'personal'} /> : null}
          {section === 'appearance' ? <AppearanceSection /> : null}
          {section === 'connections' ? <ConnectionsSection /> : null}
          {section === 'terminal' ? <TerminalSection draft={current} setDraft={next => { setDraft(next); setSaved(false); }} /> : null}
          {section === 'providers' ? <ProvidersSection status={status} setStatus={setStatus} /> : null}
          {section === 'shortcuts' ? <ShortcutsSection /> : null}
          {section === 'about' ? <AboutSection {...(onClose ? { onNavigate: onClose } : {})} /> : null}
        </div>

        {section === 'terminal' || dirty ? (
          <div className="flex shrink-0 flex-wrap items-center gap-2 border-t px-4 py-2.5 md:px-5">
            {confirming && dirty ? (
              <>
                <p role="alert" className="mr-auto text-sm font-medium">Save your terminal changes before closing?</p>
                <Button type="button" variant="ghost" size="sm" onClick={() => setConfirming(false)}>Keep editing</Button>
                <Button type="button" variant="outline" size="sm" onClick={() => { discard(); onClose?.(); }}>Discard</Button>
                <Button type="button" size="sm" onClick={() => { save(); setConfirming(false); onClose?.(); }}>Save and close</Button>
              </>
            ) : (
              <>
                <p className="mr-auto text-xs text-muted-foreground" aria-live="polite">
                  {dirty ? 'Unsaved changes' : saved ? 'Saved. Open terminals use it now.' : 'Applies to every open terminal, without restarting it.'}
                </p>
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  onClick={() => { setDraft({ ...DEFAULT_TERMINAL_SETTINGS }); setSaved(false); }}
                  disabled={sameTerminalSettings(current, DEFAULT_TERMINAL_SETTINGS)}
                >
                  Restore defaults
                </Button>
                <Button type="button" variant="outline" size="sm" onClick={discard} disabled={!dirty}>Revert</Button>
                <Button type="button" size="sm" onClick={save} disabled={!dirty}>Save</Button>
              </>
            )}
          </div>
        ) : null}
      </div>
    </div>
  );
}
