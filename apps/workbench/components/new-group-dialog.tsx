'use client';

import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { Layers } from 'lucide-react';
import { Button } from '@ax-harness/reference/components/ui/button';
import { Dialog } from '@/components/dialog';
import { Field, FormError, Select, TextInput } from '@/components/fields';
import { get, send } from '@/lib/client/api';
import { GROUP_ROLE_OPTIONS, type GroupRoleName } from '@/lib/group-roles';

interface Choice { id: string; name: string }
interface Picked { role: GroupRoleName; suggested: string | null }

/**
 * Creates a Personal project group from repositories already registered in Personal
 * mode. Checking a repository reads its profile (metadata only, nothing runs) to suggest
 * a role; the person decides. Only Axio's records change.
 */
export function NewGroupButton({ projects }: { projects: Choice[] }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [name, setName] = useState('');
  const [picked, setPicked] = useState<Record<string, Picked>>({});
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const close = () => {
    setOpen(false);
    setName('');
    setPicked({});
    setError(null);
  };

  const toggle = (id: string, checked: boolean) => {
    if (!checked) {
      setPicked(current => Object.fromEntries(Object.entries(current).filter(([key]) => key !== id)));
      return;
    }
    setPicked(current => ({ ...current, [id]: { role: 'other', suggested: null } }));
    void get<{ profile: { suggestedRole: GroupRoleName; found: string[] } }>(`/api/projects/${id}/profile`).then(reply => {
      if (!reply.ok) return;
      setPicked(current => (current[id] && current[id].suggested === null
        ? { ...current, [id]: { role: reply.data.profile.suggestedRole, suggested: reply.data.profile.found.join(', ') || 'Nothing recognised' } }
        : current));
    });
  };

  const create = async () => {
    setBusy(true);
    setError(null);
    // In the order the person checked them: the first one is the primary repository.
    const members = Object.entries(picked).map(([projectId, entry]) => ({ projectId, role: entry.role }));
    const reply = await send<{ group: { id: string } }>('POST', '/api/groups', { name, members });
    setBusy(false);
    if (!reply.ok) {
      setError(reply.error);
      return;
    }
    close();
    router.push(`/groups/${reply.data.group.id}`);
    router.refresh();
  };

  return (
    <>
      <Button type="button" variant="ghost" size="sm" onClick={() => setOpen(true)}>
        <Layers aria-hidden />New group
      </Button>
      <Dialog
        open={open}
        onClose={close}
        title="New project group"
        description="One project made of several local repositories, such as a frontend and its API. Folders are not moved or changed."
        footer={(
          <>
            <Button type="button" variant="ghost" onClick={close}>Cancel</Button>
            <Button type="button" onClick={() => void create()} disabled={busy || !name.trim()}>Create group</Button>
          </>
        )}
      >
        <div className="grid gap-4">
          <Field label="Name" htmlFor="group-name">
            <TextInput id="group-name" value={name} maxLength={80} onChange={event => setName(event.target.value)} autoFocus />
          </Field>
          <fieldset className="grid gap-2">
            <legend className="mb-1 text-sm font-medium">Repositories</legend>
            {projects.length === 0 ? <p className="text-sm text-muted-foreground">Every Personal repository is already in a group. Add a project first, or create an empty group.</p> : null}
            {projects.map(project => {
              const entry = picked[project.id];
              return (
                <div key={project.id} className="grid grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-x-2 gap-y-0.5">
                  <input id={`group-pick-${project.id}`} type="checkbox" className="size-4" checked={Boolean(entry)} onChange={event => toggle(project.id, event.target.checked)} />
                  <label htmlFor={`group-pick-${project.id}`} className="truncate text-sm">{project.name}</label>
                  {entry ? (
                    <Select aria-label={`Role of ${project.name}`} value={entry.role} onChange={event => setPicked(current => ({ ...current, [project.id]: { ...entry, role: event.target.value as GroupRoleName } }))} className="h-8 w-auto">
                      {GROUP_ROLE_OPTIONS.map(option => <option key={option.value} value={option.value}>{option.label}</option>)}
                    </Select>
                  ) : <span />}
                  {entry?.suggested ? <span className="col-start-2 col-end-4 truncate text-xs text-muted-foreground">Found: {entry.suggested}</span> : null}
                </div>
              );
            })}
          </fieldset>
          <FormError message={error} />
        </div>
      </Dialog>
    </>
  );
}
