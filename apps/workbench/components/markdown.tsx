import { Fragment, type ReactNode } from 'react';
import { cn } from '@ax-harness/reference/lib/utils';
import { CopyButton } from '@/components/copy-button';
import { inlineText, MAX_MARKDOWN_LENGTH, parseMarkdown, type Block, type Inline } from '@/lib/markdown';

/*
 * Renders an assistant reply's Markdown as React elements. Every string reaches the DOM
 * as text, never as HTML, so a reply cannot inject markup or script. Links are shown
 * with their target and are not clickable: a reply is untrusted, and Axio does not
 * follow addresses on its behalf. Headings are styled paragraphs, so a reply cannot
 * add entries to the page's own heading outline.
 */

function Inlines({ content }: { content: Inline[] }): ReactNode {
  return content.map((node, index) => {
    switch (node.t) {
      case 'text':
        return <Fragment key={index}>{node.v}</Fragment>;
      case 'code':
        return <code key={index} className="rounded bg-muted px-1 py-0.5 font-mono text-[0.85em] break-words">{node.v}</code>;
      case 'strong':
        return <strong key={index} className="font-semibold"><Inlines content={node.c} /></strong>;
      case 'em':
        return <em key={index}><Inlines content={node.c} /></em>;
      case 'link': {
        const label = inlineText(node.c);
        return (
          <span key={index}>
            {label !== node.href ? <><Inlines content={node.c} /> </> : null}
            <span className="font-mono text-[0.85em] break-all text-muted-foreground" title="Link from the reply; not opened by Axio">
              ({node.href})
            </span>
          </span>
        );
      }
    }
  });
}

const HEADING_SIZE: Record<number, string> = { 1: 'text-base', 2: 'text-base', 3: 'text-sm', 4: 'text-sm', 5: 'text-sm', 6: 'text-sm' };
const ALIGN = { left: 'text-left', center: 'text-center', right: 'text-right' } as const;

function CodeBlock({ lang, code }: { lang: string; code: string }) {
  return (
    <div className="min-w-0 overflow-hidden rounded-md border bg-muted/40">
      <div className="flex items-center justify-between gap-2 border-b px-2 py-0.5">
        <span className="font-mono text-[11px] text-muted-foreground">{lang || 'text'}</span>
        <CopyButton value={code} label={lang ? `Copy ${lang} code` : 'Copy code'} className="size-6" />
      </div>
      <pre tabIndex={0} aria-label={lang ? `${lang} code` : 'Code'} className="max-h-[28rem] overflow-auto p-2 font-mono text-xs leading-relaxed outline-none focus-visible:ring-2 focus-visible:ring-ring">
        <code>{code}</code>
      </pre>
    </div>
  );
}

function Blocks({ blocks }: { blocks: Block[] }): ReactNode {
  return blocks.map((block, index) => {
    switch (block.t) {
      case 'p':
        return <p key={index} className="whitespace-pre-wrap break-words"><Inlines content={block.c} /></p>;
      case 'h':
        return <p key={index} className={cn('mt-1 font-semibold break-words', HEADING_SIZE[block.level])}><Inlines content={block.c} /></p>;
      case 'code':
        return <CodeBlock key={index} lang={block.lang} code={block.v} />;
      case 'hr':
        return <hr key={index} className="border-border" />;
      case 'quote':
        return <blockquote key={index} className="grid gap-2 border-l-2 pl-3 text-muted-foreground"><Blocks blocks={block.c} /></blockquote>;
      case 'list': {
        const List = block.ordered ? 'ol' : 'ul';
        return (
          <List key={index} start={block.ordered && block.start !== 1 ? block.start : undefined} className={cn('grid gap-1 pl-5', block.ordered ? 'list-decimal' : 'list-disc')}>
            {block.items.map((item, itemIndex) => (
              <li key={itemIndex} className="break-words" style={item.depth ? { marginLeft: `${item.depth * 1.25}rem` } : undefined}>
                <Inlines content={item.c} />
              </li>
            ))}
          </List>
        );
      }
      case 'table':
        return (
          <div key={index} className="max-w-full overflow-x-auto rounded-md border" tabIndex={0} role="region" aria-label="Table from the reply">
            <table className="w-full border-collapse text-xs">
              <thead className="bg-muted/50">
                <tr>
                  {block.head.map((cell, column) => (
                    <th key={column} scope="col" className={cn('border-b px-2 py-1 font-medium', ALIGN[block.align[column] ?? 'left'])}><Inlines content={cell} /></th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {block.rows.map((row, rowIndex) => (
                  <tr key={rowIndex} className="border-b last:border-0">
                    {row.map((cell, column) => (
                      <td key={column} className={cn('px-2 py-1 align-top break-words', ALIGN[block.align[column] ?? 'left'])}><Inlines content={cell} /></td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        );
    }
  });
}

/** An assistant reply, rendered from its Markdown. Very long text stays plain. */
export function Markdown({ text, className }: { text: string; className?: string }) {
  if (text.length > MAX_MARKDOWN_LENGTH) return <p className={cn('whitespace-pre-wrap break-words text-sm', className)}>{text}</p>;
  return <div className={cn('grid min-w-0 gap-2.5 text-sm leading-[1.7] [word-break:keep-all] [overflow-wrap:anywhere]', className)}><Blocks blocks={parseMarkdown(text)} /></div>;
}
