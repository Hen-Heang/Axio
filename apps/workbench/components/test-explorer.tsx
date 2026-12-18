'use client';

import { useState, type ReactNode } from 'react';
import { ChevronRight, FileSearch } from 'lucide-react';
import { Button } from '@ax-harness/reference/components/ui/button';
import { FormError, Select, TextInput } from '@/components/fields';
import { get } from '@/lib/client/api';
import { explore, totalsLabel, type ExplorerFilter, type RepositoryReports } from '@/lib/test-explorer';
import type { JunitReport } from '@/lib/work/junit';

/*
 * Test reports in Personal: JUnit XML a build already wrote in each repository's standard
 * report folders, read on a click (the same read-only finder as Work), grouped by
 * repository, module and suite, failures first. Nothing runs, and a report is never
 * called current: Axio cannot tell which code it tested.
 */

interface Found { reports: JunitReport[]; truncated: boolean; headMovedAt: string | null }

const FRESHNESS: Record<string, string> = {
  'older-than-head': 'Written before the last commit or checkout',
  'revision-unknown': 'Revision unknown',
};

function when(iso: string | null): string {
  if (!iso) return '';
  const date = new Date(iso);
  return Number.isNaN(date.getTime()) ? '' : date.toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' });
}

export function TestExplorer({ repositories }: { repositories: { id: string; name: string }[] }) {
  const [found, setFound] = useState<RepositoryReports[] | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [filter, setFilter] = useState<ExplorerFilter>('all');
  const [query, setQuery] = useState('');

  async function find() {
    setLoading(true);
    setError(null);
    const results = await Promise.all(repositories.map(async repository => {
      const reply = await get<Found>(`/api/projects/${encodeURIComponent(repository.id)}/test-reports`);
      return reply.ok
        ? { projectId: repository.id, name: repository.name, reports: reply.data.reports, truncated: reply.data.truncated, error: null }
        : { projectId: repository.id, name: repository.name, reports: [], truncated: false, error: reply.error };
    }));
    setLoading(false);
    setFound(results);
    if (results.every(result => result.error)) setError(results[0]?.error ?? 'The reports could not be read.');
  }

  const tree = found ? explore(found, filter, query) : [];
  const anyReports = Boolean(found?.some(result => result.reports.length > 0));
  const several = repositories.length > 1;

  return (
    <section aria-labelledby="test-explorer-title" className="grid min-w-0 gap-3" data-testid="test-explorer">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="min-w-0">
          <h2 id="test-explorer-title" className="text-sm font-semibold">Test reports</h2>
          <p className="text-sm text-muted-foreground">JUnit reports your last build wrote{several ? ', for each repository' : ''}. Reading them runs nothing, and they may describe older code.</p>
        </div>
        <Button type="button" variant="outline" size="sm" disabled={loading} onClick={() => void find()}>
          <FileSearch className="size-4" aria-hidden /> {found ? 'Find again' : 'Find test reports'}
        </Button>
      </div>
      <FormError message={error} />
      {found && !anyReports && !error ? (
        <p className="text-sm text-muted-foreground">No reports found in build/test-results, target/surefire-reports or target/failsafe-reports. Run the tests (above, or in a terminal), then find them again.</p>
      ) : null}
      {anyReports ? (
        <>
          <div className="flex flex-wrap items-end gap-2">
            <label className="grid gap-1 text-sm">
              <span className="text-muted-foreground">Show</span>
              <Select value={filter} onChange={event => setFilter(event.target.value as ExplorerFilter)} aria-label="Show tests">
                <option value="all">All tests</option>
                <option value="failed">Failed</option>
                <option value="skipped">Skipped</option>
                <option value="passed">Passed</option>
              </Select>
            </label>
            <label className="grid min-w-48 flex-1 gap-1 text-sm">
              <span className="text-muted-foreground">Filter by name</span>
              <TextInput value={query} onChange={event => setQuery(event.target.value)} placeholder="Class or test name" aria-label="Filter tests by name" />
            </label>
          </div>
          <ul aria-label="Test reports by repository" className="grid gap-3">
            {tree.map(repository => (
              <li key={repository.projectId} className="grid gap-2 rounded-md border p-3" data-test-repository={repository.projectId}>
                <div className="flex flex-wrap items-baseline justify-between gap-2">
                  <h3 className="text-sm font-medium">{repository.name}</h3>
                  <span className={repository.totals.failed ? 'text-sm text-destructive' : 'text-sm text-muted-foreground'}>{repository.error ?? (repository.modules.length ? totalsLabel(repository.totals) : 'No matching tests')}</span>
                </div>
                {repository.truncated ? <p className="text-xs text-muted-foreground">Some reports were left out: a size or count limit was reached.</p> : null}
                {repository.modules.map(part => (
                  <div key={part.key} className="grid gap-1">
                    <p className="text-xs font-medium text-muted-foreground">{part.name === 'Root build' ? 'Root build' : `Module ${part.name}`} · {totalsLabel(part.totals)}</p>
                    <ul aria-label={`Suites in ${repository.name}${part.key ? ` ${part.name}` : ''}`} className="grid gap-1">
                      {part.suites.map(suite => (
                        <li key={suite.key}>
                          <SuiteDetails failing={suite.totals.failed > 0}>
                            <summary className="flex cursor-pointer list-none flex-wrap items-center gap-2 px-2 py-1.5 text-sm outline-none focus-visible:ring-2 focus-visible:ring-ring">
                              <ChevronRight className="size-4 shrink-0 transition-transform group-open:rotate-90" aria-hidden />
                              <span className="min-w-0 flex-1 truncate font-mono" title={suite.name}>{suite.name}</span>
                              <span className={suite.totals.failed ? 'text-xs text-destructive' : 'text-xs text-muted-foreground'}>{totalsLabel(suite.totals)}</span>
                            </summary>
                            <div className="grid gap-1 border-t px-2 py-2">
                              <p className="text-xs text-muted-foreground">
                                <span className="font-mono">{suite.file}</span>{suite.writtenAt ? ` · written ${when(suite.writtenAt)}` : ''}{suite.freshness ? ` · ${FRESHNESS[suite.freshness]}` : ''}
                              </p>
                              <ul aria-label={`Tests in ${suite.name}`} className="grid gap-0.5">
                                {suite.cases.map(entry => (
                                  <li key={`${entry.className ?? ''}:${entry.name}`} className="grid gap-0.5 text-sm">
                                    <span className="flex min-w-0 items-center gap-2">
                                      <span className={entry.outcome === 'failed' ? 'w-14 shrink-0 text-xs font-medium text-destructive' : 'w-14 shrink-0 text-xs text-muted-foreground'}>{entry.outcome === 'failed' ? 'Failed' : entry.outcome === 'skipped' ? 'Skipped' : 'Passed'}</span>
                                      <span className="min-w-0 truncate font-mono" title={entry.name}>{entry.name}</span>
                                    </span>
                                    {entry.message ? <span className="pl-16 text-xs break-words text-muted-foreground">{entry.message}</span> : null}
                                  </li>
                                ))}
                              </ul>
                            </div>
                          </SuiteDetails>
                        </li>
                      ))}
                    </ul>
                  </div>
                ))}
              </li>
            ))}
          </ul>
        </>
      ) : null}
    </section>
  );
}

/** A suite opens by itself when it first shows a failure; after that only the person toggles it. */
function SuiteDetails({ failing, children }: { failing: boolean; children: ReactNode }) {
  const [open, setOpen] = useState(failing);
  return (
    <details open={open} onToggle={event => setOpen(event.currentTarget.open)} className="group rounded border">
      {children}
    </details>
  );
}
