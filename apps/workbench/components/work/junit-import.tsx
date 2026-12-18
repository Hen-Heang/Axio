'use client';

import { useRouter } from 'next/navigation';
import { useId, useRef, useState } from 'react';
import { FileSearch, FileUp } from 'lucide-react';
import { Button } from '@ax-harness/reference/components/ui/button';
import { FormError, Select } from '@/components/fields';
import { get, send } from '@/lib/client/api';
import { junitEvidence, parseJunit, type JunitReport } from '@/lib/work/junit';
import type { AcceptanceCriterion } from '@/lib/work/types';

const MAX_FILE = 5 * 1024 * 1024;

/**
 * Import JUnit XML reports the person picks, and map tests to criteria. Mapping is
 * explicit: nothing is matched by name. One test may support several criteria. A mapped
 * test records tool-observed evidence; its outcome sets the criterion (passed or
 * failed); a skipped test records nothing.
 */
interface FoundReports { reports: JunitReport[]; truncated: boolean; headMovedAt: string | null }

const FRESHNESS: Record<'older-than-head' | 'revision-unknown', string> = {
  'older-than-head': 'Older than the last commit',
  'revision-unknown': 'Revision unknown',
};

function seconds(value: number | undefined): string {
  if (value === undefined) return '—';
  return value < 1 ? `${Math.round(value * 1000)} ms` : `${value.toFixed(1)} s`;
}

export function JunitImport({ recordKey, criteria, projectId = null }: { recordKey: string; criteria: AcceptanceCriterion[]; projectId?: string | null }) {
  const router = useRouter();
  const input = useRef<HTMLInputElement>(null);
  const id = useId();
  const [reports, setReports] = useState<JunitReport[]>([]);
  const [mapping, setMapping] = useState<Record<string, string>>({});
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [found, setFound] = useState<FoundReports | null>(null);
  const [chosen, setChosen] = useState<Set<string>>(new Set());
  const [finding, setFinding] = useState(false);
  const tests = reports.flatMap((report, reportIndex) => report.cases.map((test, caseIndex) => ({ key: `${reportIndex}:${caseIndex}`, report, test })));

  async function read(files: FileList | null) {
    setError(null);
    const parsed: JunitReport[] = [];
    for (const file of Array.from(files ?? [])) {
      if (file.size > MAX_FILE) { setError(`${file.name} is larger than 5 MB.`); continue; }
      const report = parseJunit(file.name, await file.text());
      if (report.cases.length === 0) setError(`${file.name} has no JUnit test cases.`);
      else parsed.push(report);
    }
    setReports(parsed);
    setMapping({});
  }

  /** Reports a build already wrote in the project's standard folders; read by the server, run nothing. */
  async function find() {
    if (!projectId) return;
    setFinding(true);
    setError(null);
    const reply = await get<FoundReports>(`/api/projects/${encodeURIComponent(projectId)}/test-reports`);
    setFinding(false);
    if (!reply.ok) { setError(reply.error); return; }
    setFound(reply.data);
    // Preselect what the last commit has not made older; the person can change it.
    setChosen(new Set(reply.data.reports.filter(report => report.source?.freshness !== 'older-than-head').map(report => report.file)));
  }

  function useFound() {
    if (!found) return;
    setReports(found.reports.filter(report => chosen.has(report.file)));
    setMapping({});
    setFound(null);
  }

  async function apply() {
    setBusy(true);
    setError(null);
    for (const [criterionId, testKey] of Object.entries(mapping)) {
      const entry = tests.find(item => item.key === testKey);
      if (!entry || entry.test.outcome === 'skipped') continue;
      const reply = await send('PUT', `/api/work/trds/${recordKey}/results`, {
        criterionId,
        state: entry.test.outcome,
        evidence: { kind: 'tool', category: 'junit', text: junitEvidence(entry.report, entry.test) },
      });
      if (!reply.ok) { setError(`${criterionId}: ${reply.error}`); setBusy(false); return; }
    }
    setBusy(false);
    setReports([]);
    setMapping({});
    router.refresh();
  }

  return (
    <div className="grid gap-2">
      <div className="flex flex-wrap items-center gap-2">
        <input ref={input} id={id} aria-label="JUnit XML report files" tabIndex={-1} type="file" accept=".xml,text/xml,application/xml" multiple className="sr-only" onChange={event => void read(event.target.files)} />
        <Button type="button" size="sm" variant="outline" onClick={() => input.current?.click()}><FileUp className="size-4" aria-hidden />Import JUnit report</Button>
        {projectId ? <Button type="button" size="sm" variant="outline" onClick={() => void find()} disabled={finding}><FileSearch className="size-4" aria-hidden />{finding ? 'Looking…' : 'Find test reports'}</Button> : null}
        <span className="text-xs text-muted-foreground">Pick TEST-*.xml yourself, or let Axio look in the project&rsquo;s build/test-results and target/surefire-reports folders. Nothing is run.</span>
      </div>
      <FormError message={error} />
      {found ? (
        <div className="grid gap-2 rounded-lg border p-3 text-sm" data-testid="found-reports">
          {found.reports.length ? (
            <>
              <p className="text-xs text-muted-foreground">
                {found.reports.length} report{found.reports.length === 1 ? '' : 's'} found{found.truncated ? ' (a limit was reached; the list is incomplete)' : ''}. A report does not record which revision it tested: none of these counts as current, and one older than the last commit may describe other code.
              </p>
              <div className="overflow-x-auto">
                <table className="w-full min-w-[40rem] text-left text-xs">
                  <caption className="sr-only">Test reports found in the project</caption>
                  <thead className="text-muted-foreground">
                    <tr><th scope="col" className="w-8 py-1"><span className="sr-only">Use</span></th><th scope="col" className="py-1">Class</th><th scope="col">Module</th><th scope="col">Passed</th><th scope="col">Failed</th><th scope="col">Skipped</th><th scope="col">Duration</th><th scope="col">Written</th><th scope="col">Status</th></tr>
                  </thead>
                  <tbody>
                    {found.reports.map(report => (
                      <tr key={report.file} className="border-t align-top" data-freshness={report.source?.freshness}>
                        <td className="py-1.5"><input type="checkbox" aria-label={`Use ${report.file}`} checked={chosen.has(report.file)} onChange={event => setChosen(current => { const next = new Set(current); if (event.target.checked) next.add(report.file); else next.delete(report.file); return next; })} className="size-4" /></td>
                        <td className="py-1.5"><span className="font-mono">{report.suite ?? report.cases[0]?.className ?? report.file}</span><span className="block break-all text-muted-foreground" title={report.file}>{report.file}</span></td>
                        <td className="font-mono">{report.source?.module ?? 'root'}</td>
                        <td>{report.passed}</td>
                        <td className={report.failed ? 'text-destructive' : undefined}>{report.failed}</td>
                        <td>{report.skipped}</td>
                        <td>{seconds(report.duration)}</td>
                        <td><time dateTime={report.source?.modifiedAt}>{report.source ? new Date(report.source.modifiedAt).toLocaleString() : '—'}</time></td>
                        <td className={report.source?.freshness === 'older-than-head' ? 'text-warning' : 'text-muted-foreground'}>{report.source ? FRESHNESS[report.source.freshness] : '—'}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <div className="flex gap-2">
                <Button type="button" size="sm" onClick={useFound} disabled={chosen.size === 0}>Map {chosen.size} report{chosen.size === 1 ? '' : 's'} to criteria</Button>
                <Button type="button" size="sm" variant="ghost" onClick={() => setFound(null)}>Cancel</Button>
              </div>
            </>
          ) : (
            <p className="text-xs text-muted-foreground">No JUnit report was found in build/test-results or target/surefire-reports. Run the tests (Verify → project checks), then look again.</p>
          )}
        </div>
      ) : null}
      {reports.length ? (
        <div className="grid gap-2 rounded-lg bg-muted/50 p-3 text-sm">
          <p>
            {reports.map(report => `${report.file}: ${report.passed} passed, ${report.failed} failed, ${report.skipped} skipped`).join(' · ')}
          </p>
          <p className="text-xs text-muted-foreground">Choose the test that shows each criterion. Leave the rest unmapped; nothing is matched for you.</p>
          <ul className="grid gap-1.5">
            {criteria.map(criterion => (
              <li key={criterion.id} className="grid grid-cols-1 items-center gap-2 sm:grid-cols-[5rem_minmax(0,1fr)_minmax(0,18rem)]">
                <span className="font-mono text-xs">{criterion.id}</span>
                <span className="truncate text-xs text-muted-foreground" title={criterion.text}>{criterion.expected ?? criterion.text}</span>
                <Select aria-label={`Test for ${criterion.id}`} value={mapping[criterion.id] ?? ''} onChange={event => setMapping(current => {
                  const next = { ...current };
                  if (event.target.value) next[criterion.id] = event.target.value;
                  else delete next[criterion.id];
                  return next;
                })}>
                  <option value="">Not mapped</option>
                  {tests.map(entry => <option key={entry.key} value={entry.key}>{entry.test.outcome === 'passed' ? '✓' : entry.test.outcome === 'failed' ? '✗' : '–'} {entry.test.name}</option>)}
                </Select>
              </li>
            ))}
          </ul>
          <div className="flex gap-2">
            <Button type="button" size="sm" onClick={apply} disabled={busy || Object.keys(mapping).length === 0}>{busy ? 'Saving…' : `Record ${Object.keys(mapping).length} result${Object.keys(mapping).length === 1 ? '' : 's'}`}</Button>
            <Button type="button" size="sm" variant="ghost" onClick={() => { setReports([]); setMapping({}); }}>Cancel</Button>
          </div>
        </div>
      ) : null}
    </div>
  );
}
