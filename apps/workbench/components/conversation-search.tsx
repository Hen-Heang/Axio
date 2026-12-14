'use client';

import { useCallback, useEffect, useId, useRef, useState, type KeyboardEvent, type ReactNode } from 'react';
import { ChevronDown, ChevronUp, Search, X } from 'lucide-react';
import { Button } from '@ax-harness/reference/components/ui/button';
import { TextInput } from '@/components/fields';
import { t } from '@/lib/i18n';
import { findMatches } from '@/lib/text-search';

/*
 * Find in one conversation. The search reads the text already rendered on this page
 * and nothing else: no request, no index, no stored query, so a conversation's content
 * never leaves the pane it is shown in. The command palette still lists sessions by
 * title only.
 *
 * Matches are painted with the CSS Custom Highlight API, which marks ranges without
 * changing the DOM, so a streaming turn React is still rendering is never disturbed. A
 * browser without the API still gets the count, the scroll and the folded sections
 * opened. Ctrl+F (⌘F) opens it while the conversation has focus; pressing it again in
 * the search box hands over to the browser's own find.
 */

const ALL = 'ax-find';
const CURRENT = 'ax-find-current';

/** Two panes can search at once; the page has one highlight registry, so they share it. */
const painted = new Map<symbol, { all: Range[]; current: Range | null }>();

function repaint() {
  if (typeof CSS === 'undefined' || !('highlights' in CSS) || typeof Highlight === 'undefined') return;
  const all: Range[] = [];
  const current: Range[] = [];
  for (const entry of painted.values()) {
    all.push(...entry.all);
    if (entry.current) current.push(entry.current);
  }
  if (all.length) CSS.highlights.set(ALL, new Highlight(...all));
  else CSS.highlights.delete(ALL);
  if (current.length) CSS.highlights.set(CURRENT, new Highlight(...current));
  else CSS.highlights.delete(CURRENT);
}

function textNodes(root: HTMLElement): Text[] {
  const nodes: Text[] = [];
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    if (node.nodeValue && node.nodeValue.trim()) nodes.push(node as Text);
  }
  return nodes;
}

function reveal(range: Range) {
  const element = range.startContainer.parentElement;
  // A match inside a folded section (a tool call, a long prompt) opens it.
  for (let node = element?.closest('details:not([open])'); node; node = node.parentElement?.closest('details:not([open])') ?? null) {
    (node as HTMLDetailsElement).open = true;
  }
  element?.scrollIntoView({ block: 'center', behavior: 'smooth' });
}

export function ConversationSearch({ label, children }: { label: string; children: ReactNode }) {
  const uid = useId();
  const owner = useRef(Symbol('conversation-search'));
  const region = useRef<HTMLDivElement>(null);
  const input = useRef<HTMLInputElement>(null);
  const opener = useRef<HTMLButtonElement>(null);
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [ranges, setRanges] = useState<Range[]>([]);
  const [index, setIndex] = useState(0);

  const measure = useCallback(() => {
    const root = region.current;
    if (!root || !open) return setRanges([]);
    const nodes = textNodes(root);
    const next = findMatches(nodes.map(node => node.nodeValue ?? ''), query).map(match => {
      const range = document.createRange();
      range.setStart(nodes[match.piece]!, match.start);
      range.setEnd(nodes[match.piece]!, match.end);
      return range;
    });
    setRanges(next);
    setIndex(current => (next.length === 0 ? 0 : Math.min(current, next.length - 1)));
  }, [open, query]);

  // Search again as the query changes, and as new text streams into the conversation.
  useEffect(() => {
    measure();
    const root = region.current;
    if (!root || !open) return;
    let frame = 0;
    const observer = new MutationObserver(() => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(measure);
    });
    observer.observe(root, { childList: true, subtree: true, characterData: true });
    return () => {
      cancelAnimationFrame(frame);
      observer.disconnect();
    };
  }, [measure, open]);

  useEffect(() => {
    const key = owner.current;
    painted.set(key, { all: ranges, current: ranges[index] ?? null });
    repaint();
    return () => {
      painted.delete(key);
      repaint();
    };
  }, [ranges, index]);

  function show() {
    setOpen(true);
    window.requestAnimationFrame(() => {
      input.current?.focus();
      input.current?.select();
    });
  }

  function close() {
    setOpen(false);
    setQuery('');
    setIndex(0);
    // The button returns on the next render; focus it then.
    window.requestAnimationFrame(() => opener.current?.focus());
  }

  function step(by: number) {
    if (ranges.length === 0) return;
    const next = (index + by + ranges.length) % ranges.length;
    setIndex(next);
    reveal(ranges[next]!);
  }

  function onInputKey(event: KeyboardEvent<HTMLInputElement>) {
    if (event.key === 'Enter') {
      event.preventDefault();
      step(event.shiftKey ? -1 : 1);
    } else if (event.key === 'Escape') {
      event.preventDefault();
      event.stopPropagation();
      close();
    }
  }

  function onRegionKey(event: KeyboardEvent<HTMLDivElement>) {
    // Inside the search box, Ctrl+F falls through to the browser's own find.
    if (event.target === input.current) return;
    if ((event.ctrlKey || event.metaKey) && !event.altKey && !event.shiftKey && event.key.toLowerCase() === 'f') {
      event.preventDefault();
      show();
    }
  }

  const count = query.trim()
    ? ranges.length ? t('conversationSearch.count', { current: index + 1, total: ranges.length }) : t('conversationSearch.none')
    : '';

  return (
    // Focusable without a tab stop, so a click in the conversation gives it focus and
    // Ctrl+F then searches this conversation rather than the whole page.
    <div tabIndex={-1} onKeyDown={onRegionKey} className="grid min-w-0 gap-3 outline-none">
      <div className="flex min-h-9 flex-wrap items-center justify-end gap-2">
        {open ? (
          <div role="search" aria-label={`${t('conversationSearch.label')}: ${label}`} className="flex min-w-0 flex-1 flex-wrap items-center gap-1.5 sm:flex-none">
            <label htmlFor={`${uid}-find`} className="sr-only">{t('conversationSearch.label')}</label>
            <TextInput
              ref={input}
              id={`${uid}-find`}
              type="search"
              value={query}
              onChange={event => { setQuery(event.target.value); setIndex(0); }}
              onKeyDown={onInputKey}
              placeholder={t('conversationSearch.placeholder')}
              aria-describedby={`${uid}-count ${uid}-scope`}
              autoComplete="off"
              spellCheck={false}
              className="h-8 min-w-0 flex-1 sm:w-64"
            />
            <span id={`${uid}-count`} role="status" className="min-w-16 text-xs tabular-nums text-muted-foreground">{count}</span>
            <span id={`${uid}-scope`} className="sr-only">{t('conversationSearch.scope')}</span>
            <Button type="button" variant="ghost" size="icon" onClick={() => step(-1)} disabled={ranges.length === 0} aria-label={t('conversationSearch.previous')} title={`${t('conversationSearch.previous')} (Shift+Enter)`}>
              <ChevronUp aria-hidden />
            </Button>
            <Button type="button" variant="ghost" size="icon" onClick={() => step(1)} disabled={ranges.length === 0} aria-label={t('conversationSearch.next')} title={`${t('conversationSearch.next')} (Enter)`}>
              <ChevronDown aria-hidden />
            </Button>
            <Button type="button" variant="ghost" size="icon" onClick={close} aria-label={t('conversationSearch.close')} title={`${t('conversationSearch.close')} (Esc)`}>
              <X aria-hidden />
            </Button>
          </div>
        ) : (
          <Button ref={opener} type="button" variant="ghost" size="sm" onClick={show} title={`${t('conversationSearch.open')} (Ctrl+F / ⌘F)`} aria-keyshortcuts="Control+F Meta+F">
            <Search aria-hidden />
            {t('conversationSearch.open')}
          </Button>
        )}
      </div>
      <div ref={region} className="min-w-0">{children}</div>
    </div>
  );
}
