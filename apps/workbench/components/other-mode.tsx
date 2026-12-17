'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { Briefcase, User } from 'lucide-react';
import { openAddProject } from '@/components/add-project-dialog';
import { setMode } from '@/components/shell/mode-switch';
import type { Mode } from '@/lib/mode';

/**
 * Shown instead of a record that belongs to the other mode, reached by a direct URL, an
 * old tab or a remembered link. It names the mode and offers to switch; nothing of the
 * record is shown, and nothing it started is stopped.
 */
export function OtherMode({ owner, what = 'This page' }: { owner: Mode; what?: string }) {
  const router = useRouter();
  const label = owner === 'work' ? 'Work' : 'Personal';
  const Icon = owner === 'work' ? Briefcase : User;
  return (
    <main className="mx-auto grid max-w-lg gap-3 px-6 py-16 text-center" data-testid="other-mode">
      <Icon className="mx-auto size-6 text-muted-foreground" aria-hidden />
      <h1 className="text-base font-semibold">{what} belongs to {label} mode</h1>
      <p className="text-sm text-muted-foreground">
        Work and Personal records are kept apart. Switch to {label} to open it; anything running there keeps running.
      </p>
      <div className="flex justify-center gap-2">
        <button
          type="button"
          onClick={() => { setMode(owner); router.refresh(); }}
          className="inline-flex h-8 items-center rounded-md bg-primary px-3 text-sm font-medium text-primary-foreground outline-none hover:bg-primary/90 focus-visible:ring-2 focus-visible:ring-ring"
        >
          Switch to {label}
        </button>
        <Link href="/" className="inline-flex h-8 items-center rounded-md border px-3 text-sm outline-none hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring">
          Go to Home
        </Link>
      </div>
    </main>
  );
}

/** The Terminal page in Work mode before any company repository is registered. */
export function NoWorkRepository() {
  return (
    <main className="mx-auto grid max-w-lg gap-3 px-6 py-16 text-center" data-testid="no-work-repository">
      <Briefcase className="mx-auto size-6 text-muted-foreground" aria-hidden />
      <h1 className="text-base font-semibold">No work repository connected.</h1>
      <p className="text-sm text-muted-foreground">
        Terminals open in a TRD&apos;s repository. Connect one from a TRD, or add a company repository here.
      </p>
      <div className="flex justify-center gap-2">
        <button
          type="button"
          onClick={() => openAddProject()}
          className="inline-flex h-8 items-center rounded-md bg-primary px-3 text-sm font-medium text-primary-foreground outline-none hover:bg-primary/90 focus-visible:ring-2 focus-visible:ring-ring"
        >
          Connect repository
        </button>
        <Link href="/" className="inline-flex h-8 items-center rounded-md border px-3 text-sm outline-none hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring">
          Go to My TRDs
        </Link>
      </div>
    </main>
  );
}
