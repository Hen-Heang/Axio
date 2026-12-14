'use client';

import { useState, type SubmitEvent } from 'react';
import { useRouter } from 'next/navigation';
import { Button } from '@ax-harness/reference/components/ui/button';
import { Field, FormError, TextInput } from '@/components/fields';
import { send } from '@/lib/client/api';

export function AddProjectForm() {
  const router = useRouter();
  const [root, setRoot] = useState('');
  const [name, setName] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function submit(event: SubmitEvent<HTMLFormElement>) {
    event.preventDefault();
    setBusy(true);
    setError(null);
    const result = await send('POST', '/api/projects', { root, name });
    setBusy(false);
    if (!result.ok) {
      setError(result.error);
      return;
    }
    setRoot('');
    setName('');
    router.refresh();
  }

  return (
    <form onSubmit={submit} className="grid grid-cols-1 gap-3" aria-label="Add project">
      <Field label="Repository path" htmlFor="project-root" hint="Absolute path to a local directory. Axio records the path; it does not read or change the files inside.">
        <TextInput id="project-root" value={root} onChange={event => setRoot(event.target.value)} placeholder="C:\work\my-service" required aria-invalid={error ? true : undefined} />
      </Field>
      <Field label="Name (optional)" htmlFor="project-name" hint="Defaults to the directory name.">
        <TextInput id="project-name" value={name} onChange={event => setName(event.target.value)} maxLength={120} />
      </Field>
      <FormError message={error} />
      <div><Button type="submit" disabled={busy}>{busy ? 'Adding…' : 'Add project'}</Button></div>
    </form>
  );
}
