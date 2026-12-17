/**
 * Keys for per-browser display preferences, and the script that applies them before
 * first paint (inlined by the root layout), so a dark theme, a collapsed sidebar or a
 * closed context panel never flashes in the wrong state. No React here: the server
 * layout imports this file.
 */
export const THEME_KEY = 'ax-workbench-theme';
export const SIDEBAR_KEY = 'ax-workbench-sidebar';
export const CONTEXT_KEY = 'ax-workbench-context-panel';

/**
 * Whether the task details drawer starts open: a saved choice wins; with none, Work keeps
 * it open (requirement and checks beside the work) and Personal starts with it closed, so
 * a conversation has the whole width. Mirrored by PRE_PAINT, which reads the mode cookie.
 */
export function detailsOpen(saved: string | null, mode: 'work' | 'personal'): boolean {
  if (saved === 'open') return true;
  if (saved === 'closed') return false;
  return mode === 'work';
}
/** Which project-tree rows are open; read after hydration only, so it needs no pre-paint. */
export const TREE_KEY = 'ax-workbench-tree';
/** The task page's side panel: which tab is open, and its width in pixels from 1280 px. */
export const INSPECTOR_TAB_KEY = 'ax-workbench-inspector-tab';
export const INSPECTOR_WIDTH_KEY = 'ax-workbench-inspector-width';
export const INSPECTOR_WIDTH = { min: 300, initial: 360, max: 560 } as const;

export const PRE_PAINT = `try{var d=document.documentElement,s=localStorage,t=s.getItem('${THEME_KEY}');if(t==='dark'||(t!=='light'&&matchMedia('(prefers-color-scheme: dark)').matches))d.classList.add('dark');if(s.getItem('${SIDEBAR_KEY}')==='collapsed')d.dataset.sidebar='collapsed';var c=s.getItem('${CONTEXT_KEY}');if(c==='closed'||(c!=='open'&&!/(^|; *)axio_mode=work(;|$)/.test(document.cookie)))d.dataset.context='closed';var w=Number(s.getItem('${INSPECTOR_WIDTH_KEY}'));if(w>=${INSPECTOR_WIDTH.min}&&w<=${INSPECTOR_WIDTH.max})d.style.setProperty('--inspector-width',Math.round(w)+'px')}catch(e){try{if(matchMedia('(prefers-color-scheme: dark)').matches)document.documentElement.classList.add('dark')}catch(e){}}`;
