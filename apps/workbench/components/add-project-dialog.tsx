'use client';

import { useCallback, useEffect, useId, useRef, useState, useSyncExternalStore, type SubmitEvent } from 'react';
import { useRouter } from 'next/navigation';
import { CheckCircle2, Plus, X } from 'lucide-react';
import { Button } from '@ax-harness/reference/components/ui/button';
import { Field, TextInput } from '@/components/fields';
import { FolderBrowser } from '@/components/folder-browser';
import { setPreference } from '@/components/shell/preferences';
import { send } from '@/lib/client/api';
import { trapTab } from '@/lib/client/focus-trap';
import { browserPlatform, exampleFolder, LAST_PROJECT_KEY, PROJECT_ADDED, suggestProjectName, typedPath } from '@/lib/add-project';
import { RECORDS_CHANGED } from '@/lib/workspace-tree';

/*
 * The one Add project dialog. The sidebar's +, Home's project picker, the Projects
 * page, the command palette and every empty state open this same dialog through
 * `openAddProject()`, and it posts to the same route as before, so the server's checks
 * apply unchanged: an absolute local directory, no network share or drive root, no
 * duplicate. Adding records the folder's path and nothing else: nothing inside the
 * folder is read, no command runs and no assistant starts.
 *
 * It opens over the current screen, so a draft on Home and every running terminal stay
 * as they are. A native modal <dialog>: the page behind is inert, Escape closes it, and
 * focus returns to whatever opened it (or, if that is gone, to the sidebar's Add project
 * button, else the page).
 *
 * Browse opens a folder browser inside the dialog (folder names only, from
 * GET /api/folders) rather than the operating system's picker: a browser cannot hand a
 * web page a folder's absolute path, and the server opening a native picker would mean
 * running a program, which Axio does not do. The path can also be typed or pasted
 * (Windows' "Copy as path" quotes are accepted).
 */

export const OPEN_ADD_PROJECT = 'axio:open-add-project';

const noSubscribe = () => () => undefined;

export function openAddProject() {
  window.dispatchEvent(new Event(OPEN_ADD_PROJECT));
}

interface Added { id: string; name: string }

function fallbackFocus(): HTMLElement | null {
  const visible = (element: Element | null): element is HTMLElement =>
    element instanceof HTMLElement && element.getClientRects().length > 0;
  const sidebar = document.querySelector('[data-add-project-trigger]');
  if (visible(sidebar)) return sidebar;
  return document.getElementById('main');
}

export function AddProjectDialog() {
  const router = useRouter();
  const dialog = useRef<HTMLDialogElement>(null);
  const returnTo = useRef<HTMLElement | null>(null);
  const pathInput = useRef<HTMLInputElement>(null);
  const [open, setOpen] = useState(false);
  const [root, setRoot] = useState('');
  const [name, setName] = useState('');
  const [nameEdited, setNameEdited] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [toast, setToast] = useState<Added | null>(null);
  const [browsing, setBrowsing] = useState(false);
  const pathId = useId();
  // The example follows this computer: no Windows drive letter on a Mac. The server render uses the Mac form.
  const placeholder = exampleFolder(useSyncExternalStore(noSubscribe, () => browserPlatform(navigator.userAgent), () => 'mac' as const));
  const nameId = useId();
  const errorId = useId();

  const show = useCallback(() => {
    const active = document.activeElement;
    if (active instanceof HTMLElement && !dialog.current?.contains(active)) returnTo.current = active;
    setRoot('');
    setName('');
    setNameEdited(false);
    setError(null);
    setBusy(false);
    setBrowsing(false);
    setOpen(true);
  }, []);

  const close = useCallback(() => {
    setOpen(false);
    dialog.current?.close();
    const target = returnTo.current;
    returnTo.current = null;
    window.setTimeout(() => {
      const element = target?.isConnected && target.getClientRects().length > 0 ? target : fallbackFocus();
      element?.focus();
    }, 0);
  }, []);

  useEffect(() => {
    window.addEventListener(OPEN_ADD_PROJECT, show);
    return () => window.removeEventListener(OPEN_ADD_PROJECT, show);
  }, [show]);

  useEffect(() => {
    const element = dialog.current;
    if (open && element && !element.open) {
      element.showModal();
      pathInput.current?.focus();
    }
  }, [open]);

  useEffect(() => {
    if (!toast) return;
    const timer = window.setTimeout(() => setToast(null), 4000);
    return () => window.clearTimeout(timer);
  }, [toast]);

  function changeRoot(value: string) {
    setRoot(value);
    setError(null);
    if (!nameEdited) setName(suggestProjectName(value));
  }

  async function submit(event: SubmitEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    const path = typedPath(root);
    if (!path) {
      setError('Enter the folder’s full path.');
      pathInput.current?.focus();
      return;
    }
    setBusy(true);
    setError(null);
    const result = await send<{ project: Added }>('POST', '/api/projects', { root: path, name: name.trim() });
    setBusy(false);
    if (!result.ok) {
      setError(result.error);
      pathInput.current?.focus();
      return;
    }
    const added = result.data.project;
    setPreference(LAST_PROJECT_KEY, added.id);
    window.dispatchEvent(new CustomEvent(PROJECT_ADDED, { detail: added }));
    window.dispatchEvent(new Event(RECORDS_CHANGED));
    setToast(added);
    close();
    router.refresh();
  }

  return (
    <>
      <dialog
        ref={dialog}
        aria-labelledby={`${pathId}-title`}
        onCancel={event => { event.preventDefault(); close(); }}
        onKeyDown={trapTab}
        onClick={event => { if (event.target === event.currentTarget && !busy) close(); }}
        className="m-auto w-[min(560px,calc(100vw-2rem))] rounded-xl border bg-background p-0 text-foreground shadow-2xl backdrop:bg-black/50"
      >
        {open ? (
          <form onSubmit={submit} noValidate className="grid gap-4 p-4">
            <div className="flex items-center justify-between gap-2">
              <h2 id={`${pathId}-title`} className="text-base font-semibold">Add project</h2>
              <button
                type="button"
                onClick={close}
                aria-label="Close"
                title="Close (Esc)"
                className="grid size-8 place-items-center rounded-md text-muted-foreground outline-none hover:bg-muted hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring"
              >
                <X className="size-4" aria-hidden />
              </button>
            </div>

            <Field label="Project folder" htmlFor={pathId} hint="Full path to a local folder, or Browse. Axio saves the path only.">
              <div className="flex gap-2">
              <TextInput
                ref={pathInput}
                id={pathId}
                value={root}
                onChange={event => changeRoot(event.target.value)}
                placeholder={placeholder}
                autoComplete="off"
                spellCheck={false}
                required
                aria-invalid={error ? true : undefined}
                aria-describedby={error ? errorId : undefined}
                className="min-w-0 flex-1 font-mono"
              />
              <Button type="button" variant="outline" size="sm" className="h-8 shrink-0" aria-expanded={browsing} onClick={() => setBrowsing(value => !value)}>
                Browse…
              </Button>
              </div>
            </Field>
            {browsing ? (
              <FolderBrowser
                start={typedPath(root)}
                onChoose={path => {
                  changeRoot(path);
                  setBrowsing(false);
                  pathInput.current?.focus();
                }}
              />
            ) : null}
            {error ? <p id={errorId} role="alert" className="-mt-2 text-sm text-destructive">{error}</p> : null}

            <Field label="Name (optional)" htmlFor={nameId}>
              <TextInput
                id={nameId}
                value={name}
                onChange={event => { setName(event.target.value); setNameEdited(true); }}
                placeholder="From the folder name"
                maxLength={120}
                autoComplete="off"
              />
            </Field>

            <div className="flex justify-end gap-2">
              <Button type="button" variant="ghost" onClick={close} disabled={busy}>Cancel</Button>
              <Button type="submit" disabled={busy} aria-disabled={busy}>{busy ? 'Adding…' : 'Add project'}</Button>
            </div>
          </form>
        ) : null}
      </dialog>

      <div aria-live="polite" className="pointer-events-none fixed right-4 bottom-4 z-50">
        {toast ? (
          <p className="pointer-events-auto flex items-center gap-2 rounded-lg border bg-background px-3 py-2 text-sm shadow-lg">
            <CheckCircle2 className="size-4 text-status-success" aria-hidden />
            Added {toast.name}
          </p>
        ) : null}
      </div>
    </>
  );
}

/** A button that opens the dialog, for server-rendered pages and empty states. */
export function AddProjectButton({ variant = 'default', size = 'sm', label = 'Add project' }: { variant?: 'default' | 'outline' | 'ghost'; size?: 'sm' | 'default'; label?: string }) {
  return (
    <Button type="button" variant={variant} size={size} onClick={openAddProject}>
      <Plus aria-hidden />{label}
    </Button>
  );
}
