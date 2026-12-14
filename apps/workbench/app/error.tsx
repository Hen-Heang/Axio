'use client';

import { TriangleAlert } from 'lucide-react';
import { Button } from '@ax-harness/reference/components/ui/button';

/**
 * An unexpected failure while rendering a screen. Records on disk are untouched; the
 * message says what to try rather than showing a stack trace.
 */
export default function ScreenError({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  return (
    <section role="alert" className="grid grid-cols-1 max-w-prose gap-3 px-4 py-10 lg:px-6">
      <TriangleAlert className="size-5 text-destructive" aria-hidden />
      <h1 className="text-lg font-semibold">This screen could not be shown</h1>
      <p className="text-sm text-muted-foreground">
        Nothing was changed. Try again; if it keeps failing, check the terminal running Axio.
        {error.digest ? <> Reference <span className="font-mono">{error.digest}</span>.</> : null}
      </p>
      <div><Button onClick={reset}>Try again</Button></div>
    </section>
  );
}
