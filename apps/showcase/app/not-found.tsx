import type { Metadata } from 'next';
import Link from 'next/link';
import { primaryAction, secondaryAction } from '@/components/links';

export const metadata: Metadata = { title: 'Page not found', robots: { index: false } };

export default function NotFound() {
  return (
    <div className="mx-auto flex max-w-6xl flex-col gap-4 px-4 py-20 lg:px-6">
      <p className="font-mono text-xs text-muted-foreground">404</p>
      <h1 className="text-2xl font-semibold tracking-tight">Page not found</h1>
      <p className="max-w-xl text-sm text-muted-foreground">
        There is no page at this address. This site is a static description of Axio; the application itself runs only on your computer.
      </p>
      <div className="flex flex-wrap gap-2 pt-2">
        <Link href="/" className={primaryAction}>Home</Link>
        <Link href="/reference/" className={secondaryAction}>Engineering reference</Link>
        <Link href="/getting-started/" className={secondaryAction}>Get started</Link>
      </div>
    </div>
  );
}
