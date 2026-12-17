'use client';

import { useRouter } from 'next/navigation';
import { useEffect, useId, useState } from 'react';
import { Button } from '@ax-harness/reference/components/ui/button';
import { FormError } from '@/components/fields';
import { get, send } from '@/lib/client/api';
import { formatWhen } from '@/lib/format';
import { StatusIndicator } from '@/components/page';
import { connectionSummary } from '@/components/work/connection-status';
import { COMPACT_SELECT, SettingRow, SettingsGroup, Switch } from './settings-controls';

interface Status {
  source: 'none' | 'we-adp' | 'demo';
  state: string;
  message: string;
  capabilities: string[];
  endpointSet: boolean;
  cacheRemote: boolean;
  demo: boolean;
  sync: { lastSyncedAt: string | null; error: string | null };
}

const STATE_LABEL: Record<string, string> = {
  'not-configured': 'Not configured', disabled: 'Not connected yet', connected: 'Connected', unavailable: 'Not reachable', 'auth-required': 'Needs authorization', error: 'Error',
};

/**
 * Settings → Connections: the WE-ADP source. The endpoint is written here and kept in
 * Axio's data home; it is never shown back (only "set"), and nothing about the relay's
 * own output reaches this page. Only read tools are ever called.
 */
export function ConnectionsSection() {
  const router = useRouter();
  const ids = { source: useId(), endpoint: useId(), cache: useId() };
  const [status, setStatus] = useState<Status | null>(null);
  const [endpoint, setEndpoint] = useState('');
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [configuring, setConfiguring] = useState(false);
  const [cleared, setCleared] = useState<string | null>(null);

  useEffect(() => {
    void get<Status>('/api/work/connection').then(reply => { if (reply.ok) setStatus(reply.data); else setError(reply.error); });
  }, []);

  async function load(test: boolean) {
    setBusy(test ? 'test' : 'load');
    setError(null);
    const reply = await get<Status>(`/api/work/connection${test ? '?test=1' : ''}`);
    setBusy(null);
    if (reply.ok) setStatus(reply.data);
    else setError(reply.error);
  }

  async function save(change: { source?: Status['source']; endpoint?: string | null; cacheRemote?: boolean }) {
    setBusy('save');
    setError(null);
    const reply = await send('PUT', '/api/work/connection', change);
    setBusy(null);
    if (!reply.ok) {
      setError(reply.error);
      return;
    }
    setEndpoint('');
    await load(false);
    router.refresh();
  }

  async function clearCache() {
    setBusy('clear');
    setError(null);
    setCleared(null);
    const reply = await send<{ cleared: number }>('POST', '/api/work/connection', { clearCache: true });
    setBusy(null);
    if (!reply.ok) {
      setError(reply.error);
      return;
    }
    setCleared(`Cleared ${reply.data.cleared} TRD${reply.data.cleared === 1 ? '' : 's'}. Refresh to read them again.`);
    router.refresh();
  }

  if (!status) return <p className="text-sm text-muted-foreground" aria-live="polite">{error ?? 'Reading the connection…'}</p>;

  const summary = connectionSummary({
    state: status.state, message: status.message, demo: status.demo || status.source === 'demo', configured: status.source !== 'none',
    lastSyncedAt: status.sync.lastSyncedAt, syncError: status.sync.error, refreshing: busy === 'test',
  });
  // The endpoint form opens by itself only when it is the missing piece.
  const showConfig = configuring || !status.endpointSet;

  return (
    <div className="grid gap-5">
      {/* One summary of the connection; the technical detail is under Details. */}
      <section aria-label="WE-ADP connection" className="grid gap-3 rounded-lg bg-muted/40 p-4">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="grid gap-1">
            <h3 className="text-section-title">WE-ADP</h3>
            <p className="flex flex-wrap items-center gap-x-2 text-body-sm">
              <StatusIndicator tone={summary.tone}>{summary.text}</StatusIndicator>
              {status.source !== 'none' ? <span className="text-muted-foreground">· Read-only</span> : null}
            </p>
            <p className="text-body-sm text-muted-foreground">{status.message}</p>
          </div>
          <div className="flex flex-wrap gap-2">
            <Button type="button" size="sm" variant="outline" onClick={() => void load(true)} disabled={busy !== null || status.source === 'none'} aria-busy={busy === 'test'}>
              {busy === 'test' ? 'Testing…' : 'Test connection'}
            </Button>
            {status.endpointSet ? (
              <Button type="button" size="sm" variant="ghost" aria-expanded={showConfig} onClick={() => setConfiguring(value => !value)}>Configure</Button>
            ) : null}
          </div>
        </div>
      </section>

      <SettingsGroup>
        <SettingRow label="Source" htmlFor={ids.source} description="Demo data is synthetic and listed only while Demo is selected">
          <select id={ids.source} className={COMPACT_SELECT} value={status.source} disabled={busy !== null}
            onChange={event => void save({ source: event.target.value as Status['source'] })}>
            <option value="none">Off</option>
            <option value="we-adp" disabled={!status.endpointSet}>WE-ADP (MCP)</option>
            <option value="demo">Demo data</option>
          </select>
        </SettingRow>
        {showConfig ? (
          <SettingRow
            label="MCP endpoint"
            htmlFor={ids.endpoint}
            description={status.endpointSet ? 'Set. Enter a new one to replace it.' : 'The same URL your Claude Code developer server uses'}
            help={(
              <>
                <p>Axio starts the same <code className="font-mono">mcp-remote</code> relay your Claude Code uses, with a fixed command and this URL, and only reads TRDs. It never changes a TRD&apos;s status.</p>
                <p>Axio reads no credential. If WE-ADP needs authorization, authorize the developer server once in Claude Code (<code className="font-mono">/mcp</code>), then test again.</p>
                <p>Plain http is accepted only for a private address. Confirm your company allows this before connecting.</p>
              </>
            )}
          >
            <form className="flex gap-2" onSubmit={event => { event.preventDefault(); void save({ endpoint, source: 'we-adp' }); }}>
              <input id={ids.endpoint} type="url" inputMode="url" autoComplete="off" spellCheck={false} placeholder="http://…/mcp" value={endpoint}
                onChange={event => setEndpoint(event.target.value)} className={`${COMPACT_SELECT} w-56`} />
              <Button type="submit" size="sm" disabled={busy !== null || !endpoint.trim()}>Save</Button>
            </form>
          </SettingRow>
        ) : null}
        <SettingRow label="Keep TRD text on disk" htmlFor={ids.cache} description={status.cacheRemote ? 'TRD text is cached in Axio’s data home, so My TRDs opens offline' : 'Memory only: TRD text is gone when Axio stops; your local work is kept'}>
          <Switch id={ids.cache} label="Keep TRD text on disk" checked={status.cacheRemote} disabled={busy !== null} onChange={next => void save({ cacheRemote: next })} />
        </SettingRow>
        <SettingRow label="Cached TRD text" description={cleared ? <span role="status">{cleared}</span> : 'Removes the requirement, criteria and review text Axio keeps. Your results, notes and mappings stay.'}>
          <Button type="button" size="sm" variant="outline" disabled={busy !== null} aria-busy={busy === 'clear'} onClick={() => void clearCache()}>{busy === 'clear' ? 'Clearing…' : 'Clear cached TRDs'}</Button>
        </SettingRow>
        {status.source !== 'none' ? (
          <SettingRow label="Disconnect" description="Stops reading from this source. Your local work and cached TRDs are kept.">
            <Button type="button" size="sm" variant="ghost" disabled={busy !== null} onClick={() => void save({ source: 'none' })}>Disconnect</Button>
          </SettingRow>
        ) : null}
      </SettingsGroup>

      <details className="group text-body-sm">
        <summary className="cursor-pointer rounded-sm text-muted-foreground outline-none select-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring">Details</summary>
        <dl className="mt-2 grid grid-cols-[9rem_minmax(0,1fr)] gap-x-3 gap-y-1.5">
          <dt className="text-muted-foreground">Last sync</dt><dd>{status.sync.lastSyncedAt ? formatWhen(status.sync.lastSyncedAt) : 'Never'}</dd>
          {status.sync.error ? <><dt className="text-muted-foreground">Last error</dt><dd className="break-words text-destructive">{status.sync.error}</dd></> : null}
          <dt className="text-muted-foreground">Read capabilities</dt><dd className="font-mono text-meta break-words">{status.capabilities.length ? status.capabilities.join(', ') : 'Known after a test or refresh'}</dd>
          <dt className="text-muted-foreground">Never called</dt><dd className="font-mono text-meta">update_trd_status</dd>
        </dl>
      </details>
      <FormError message={error} />
    </div>
  );
}
