'use client';

import { useRouter } from 'next/navigation';
import { useId, useRef, useState } from 'react';
import { FileUp } from 'lucide-react';
import { Button } from '@ax-harness/reference/components/ui/button';
import { FormError, Select } from '@/components/fields';
import { send } from '@/lib/client/api';
import { junitEvidence, parseJunit, type JunitReport } from '@/lib/work/junit';
import type { AcceptanceCriterion } from '@/lib/work/types';

const MAX_FILE = 5 * 1024 * 1024;

/**
 * Import JUnit XML reports the person picks, and map tests to criteria. Mapping is
 * explicit: nothing is matched by name. One test may support several criteria. A mapped
 * test records tool-observed evidence; its outcome sets the criterion (passed or
 * failed); a skipped test records nothing.
 */
export function JunitImport({ recordKey, criteria }: { recordKey: string; criteria: AcceptanceCriterion[] }) {
  const router = useRouter();
  const input = useRef<HTMLInputElement>(null);
  const id = useId();
  const [reports, setReports] = useState<JunitReport[]>([]);
  const [mapping, setMapping] = useState<Record<string, string>>({});
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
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
        <span className="text-xs text-muted-foreground">Pick TEST-*.xml from build/test-results or target/surefire-reports. Read in this browser only.</span>
      </div>
      <FormError message={error} />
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
