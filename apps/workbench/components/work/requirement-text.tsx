'use client';

import { useState, type ReactNode } from 'react';
import { CopyButton } from '@/components/copy-button';

/*
 * WE-ADP's requirement text, readable: "## Heading" sections become collapsible blocks,
 * "- " and "1. " lines become lists, ``` fences and `inline` become code, and "|" rows
 * stay monospaced. Only text is produced (React escapes everything): no HTML, no links,
 * no images, so nothing embedded runs and nothing remote loads. The original wording is
 * one click away.
 */

const LONG = 1200;

function inline(text: string): ReactNode[] {
  return text.split(/(`[^`\n]+`)/g).map((part, index) =>
    part.startsWith('`') && part.endsWith('`') && part.length > 2
      ? <code key={index} className="rounded bg-muted px-1 py-0.5 font-mono text-[0.8125em]">{part.slice(1, -1)}</code>
      : part,
  );
}

function blocks(text: string): ReactNode[] {
  const lines = text.split(/\r?\n/);
  const out: ReactNode[] = [];
  let index = 0;
  while (index < lines.length) {
    const line = lines[index]!;
    if (line.trim().startsWith('```')) {
      const code: string[] = [];
      index += 1;
      while (index < lines.length && !lines[index]!.trim().startsWith('```')) code.push(lines[index++]!);
      index += 1;
      out.push(<pre key={out.length} className="overflow-x-auto rounded-md bg-muted/40 p-2 font-mono text-xs">{code.join('\n')}</pre>);
      continue;
    }
    const kind = /^\s*[-*]\s+/.test(line) ? 'ul' : /^\s*\d+[.)]\s+/.test(line) ? 'ol' : /^\s*\|/.test(line) ? 'table' : line.trim() === '' ? 'blank' : 'p';
    if (kind === 'blank') { index += 1; continue; }
    const group: string[] = [];
    while (index < lines.length) {
      const next = lines[index]!;
      const same = kind === 'ul' ? /^\s*[-*]\s+/.test(next) || (/^\s{2,}\S/.test(next) && group.length > 0)
        : kind === 'ol' ? /^\s*\d+[.)]\s+/.test(next) || (/^\s{2,}\S/.test(next) && group.length > 0)
        : kind === 'table' ? /^\s*\|/.test(next)
        : next.trim() !== '' && !/^\s*([-*]|\d+[.)])\s+/.test(next) && !/^\s*\|/.test(next) && !next.trim().startsWith('```');
      if (!same) break;
      group.push(next);
      index += 1;
    }
    if (kind === 'ul' || kind === 'ol') {
      const items = group.reduce<string[]>((acc, entry) => {
        if (/^\s*([-*]|\d+[.)])\s+/.test(entry)) acc.push(entry.replace(/^\s*([-*]|\d+[.)])\s+/, ''));
        else acc[acc.length - 1] += `\n${entry.trim()}`;
        return acc;
      }, []);
      const List = kind;
      out.push(<List key={out.length} className={kind === 'ul' ? 'list-disc pl-5' : 'list-decimal pl-5'}>{items.map((item, i) => <li key={i} className="whitespace-pre-wrap break-words">{inline(item)}</li>)}</List>);
    } else if (kind === 'table') {
      out.push(<pre key={out.length} className="overflow-x-auto font-mono text-xs">{group.join('\n')}</pre>);
    } else {
      out.push(<p key={out.length} className="whitespace-pre-wrap break-words">{inline(group.join('\n'))}</p>);
    }
  }
  return out;
}

export function RequirementText({ text }: { text: string }) {
  const [original, setOriginal] = useState(false);
  const parts = text.split(/^## /m);
  const intro = parts[0]!.trim();
  const sections = parts.slice(1).map(part => {
    const newline = part.indexOf('\n');
    return newline < 0 ? { heading: part.trim(), body: '' } : { heading: part.slice(0, newline).trim(), body: part.slice(newline + 1).trim() };
  });
  return (
    <div className="grid gap-2">
      <div className="flex items-center gap-2">
        <button type="button" onClick={() => setOriginal(value => !value)} aria-pressed={original} className="rounded-sm text-xs text-muted-foreground underline-offset-4 outline-none hover:underline focus-visible:ring-2 focus-visible:ring-ring">
          {original ? 'Formatted view' : 'Original text'}
        </button>
        <CopyButton value={text} label="Copy requirement" />
      </div>
      {original ? (
        <pre className="max-h-[32rem] overflow-auto rounded-md border bg-muted/20 p-3 text-xs whitespace-pre-wrap break-words">{text}</pre>
      ) : (
        <div className="grid gap-2 text-sm leading-relaxed">
          {intro ? <div className="grid gap-2">{blocks(intro)}</div> : null}
          {sections.map((section, index) => (
            <details key={index} open={section.body.length <= LONG} className="group rounded-md border px-3 py-2">
              <summary className="cursor-pointer text-sm font-semibold outline-none focus-visible:ring-2 focus-visible:ring-ring">
                {section.heading}
                {section.body.length > LONG ? <span className="ml-2 text-xs font-normal text-muted-foreground group-open:hidden">{section.body.length.toLocaleString()} characters</span> : null}
              </summary>
              <div className="mt-2 grid gap-2">{blocks(section.body)}</div>
            </details>
          ))}
        </div>
      )}
    </div>
  );
}
