import { BrandMark } from '@ax-harness/reference/components/brand-mark';

/**
 * Axio's mark: three weft threads woven over and under two warp threads, on the accent
 * tile. "Weft" is the thread carried across a loom; the mark is that weave. Original
 * artwork drawn for this project; app/icon.svg is the same drawing for the browser tab.
 */
export { BrandMark };

export function Wordmark() {
  return (
    <span className="flex items-center gap-2 font-semibold tracking-tight">
      <BrandMark />
      <span>Axio</span>
    </span>
  );
}
