'use client';

import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { Briefcase, User } from 'lucide-react';
import { Button } from '@ax-harness/reference/components/ui/button';
import { send } from '@/lib/client/api';

/**
 * Whether a project is company work (listed under Work) or personal (listed under
 * Personal). Only this click, or confirming a TRD's repository, changes it.
 */
export function ProjectScope({ projectId, work }: { projectId: string; work: boolean }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  async function toggle() {
    setBusy(true);
    setError(null);
    const reply = await send('PUT', '/api/work/scope', { projectId, work: !work });
    setBusy(false);
    if (reply.ok) router.refresh();
    else setError(reply.error);
  }
  const Icon = work ? Briefcase : User;
  return (
    <div className="grid gap-1.5 text-sm">
      <p className="inline-flex items-center gap-1.5"><Icon className="size-4" aria-hidden />{work ? 'Work project' : 'Personal project'}</p>
      <p className="text-xs text-muted-foreground">{work ? 'Listed under Work, with its tasks and sessions. Hidden from Personal.' : 'Listed under Personal. Company projects belong under Work.'}</p>
      <div><Button type="button" size="sm" variant="outline" onClick={toggle} disabled={busy}>{work ? 'Move to Personal' : 'Mark as Work'}</Button></div>
      {error ? <p role="alert" className="text-xs text-destructive">{error}</p> : null}
    </div>
  );
}
