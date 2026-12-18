import type { JunitCase, JunitReport } from './work/junit';

/*
 * The Personal test explorer's model: JUnit reports a build already wrote, grouped by
 * repository, then module, then suite, with failures first. Pure, so the page and the
 * unit tests share it. A found report never counts as current: its freshness is carried
 * through as the finder stated it.
 */

export type ExplorerFilter = 'all' | 'failed' | 'skipped' | 'passed';

export interface Totals { passed: number; failed: number; skipped: number }

export interface SuiteNode {
  key: string;
  name: string;
  file: string;
  writtenAt: string | null;
  freshness: 'older-than-head' | 'revision-unknown' | null;
  duration: number | null;
  totals: Totals;
  cases: JunitCase[];
}

export interface ModuleNode { key: string; name: string; totals: Totals; suites: SuiteNode[] }

export interface RepositoryNode {
  projectId: string;
  name: string;
  totals: Totals;
  modules: ModuleNode[];
  truncated: boolean;
  error: string | null;
}

export interface RepositoryReports { projectId: string; name: string; reports: JunitReport[]; truncated: boolean; error: string | null }

const ORDER: Record<JunitCase['outcome'], number> = { failed: 0, skipped: 1, passed: 2 };

function add(into: Totals, from: Totals): void {
  into.passed += from.passed;
  into.failed += from.failed;
  into.skipped += from.skipped;
}

function keep(outcome: JunitCase['outcome'], filter: ExplorerFilter): boolean {
  return filter === 'all' || outcome === filter;
}

/** Failures first, then by name; a suite, module or repository with failures sorts first. */
export function explore(repositories: readonly RepositoryReports[], filter: ExplorerFilter = 'all', query = ''): RepositoryNode[] {
  const needle = query.trim().toLowerCase();
  return repositories.map(repository => {
    const modules = new Map<string, ModuleNode>();
    for (const report of repository.reports) {
      const cases = report.cases
        .filter(entry => keep(entry.outcome, filter) && (!needle || entry.name.toLowerCase().includes(needle) || (report.suite ?? '').toLowerCase().includes(needle)))
        .sort((a, b) => ORDER[a.outcome] - ORDER[b.outcome] || a.name.localeCompare(b.name));
      if (cases.length === 0) continue;
      const totals: Totals = { passed: 0, failed: 0, skipped: 0 };
      for (const entry of cases) totals[entry.outcome] += 1;
      const moduleName = report.source?.module ?? null;
      const moduleKey = moduleName ?? '';
      const part = modules.get(moduleKey) ?? { key: moduleKey, name: moduleName ?? 'Root build', totals: { passed: 0, failed: 0, skipped: 0 }, suites: [] };
      part.suites.push({
        key: report.source?.path ?? report.file,
        name: report.suite ?? report.file,
        file: report.source?.path ?? report.file,
        writtenAt: report.source?.modifiedAt ?? null,
        freshness: report.source?.freshness ?? null,
        duration: report.duration ?? null,
        totals,
        cases,
      });
      add(part.totals, totals);
      modules.set(moduleKey, part);
    }
    const list = [...modules.values()];
    for (const part of list) part.suites.sort((a, b) => b.totals.failed - a.totals.failed || a.name.localeCompare(b.name));
    list.sort((a, b) => b.totals.failed - a.totals.failed || (a.key === '' ? -1 : b.key === '' ? 1 : a.name.localeCompare(b.name)));
    const totals: Totals = { passed: 0, failed: 0, skipped: 0 };
    for (const part of list) add(totals, part.totals);
    return { projectId: repository.projectId, name: repository.name, totals, modules: list, truncated: repository.truncated, error: repository.error };
  });
}

export function totalsLabel(totals: Totals): string {
  const parts = [`${totals.passed} passed`];
  if (totals.failed) parts.unshift(`${totals.failed} failed`);
  if (totals.skipped) parts.push(`${totals.skipped} skipped`);
  return parts.join(' · ');
}
