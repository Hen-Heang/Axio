import type { Token } from '@/lib/highlight';

/**
 * One line of highlighted code. Colours come from the `ax-tok-*` classes in globals.css,
 * which hold contrast in both themes; the text itself is unchanged and fully selectable.
 */
export function HighlightedLine({ tokens }: { tokens: readonly Token[] }) {
  return (
    <>
      {tokens.map((token, index) => (token.kind
        ? <span key={index} className={`ax-tok-${token.kind}`}>{token.text}</span>
        : token.text))}
    </>
  );
}
