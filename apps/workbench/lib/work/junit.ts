/**
 * Reads a JUnit XML report (Gradle's build/test-results, Maven's surefire-reports) as
 * text. Nothing in it runs: only <testcase> elements and their outcome are read, with
 * XML entities decoded. The person picks the file, or picks one Axio found in the
 * project's standard report folders (lib/server/work/test-reports.ts); Axio never runs a
 * build to produce one.
 */
export type JunitOutcome = 'passed' | 'failed' | 'skipped';

export interface JunitCase {
  /** "ClassName.method", as the report names it. */
  name: string;
  outcome: JunitOutcome;
  /** The failure message's first line, when it failed. */
  message?: string;
  /** The test class as the report names it, fully qualified. */
  className?: string;
}

/** Where a report found in the project came from, and how it relates to the code (never "current"). */
export interface JunitSource {
  /** The report's path in the project, with forward slashes. */
  path: string;
  /** The Gradle or Maven module, or null for the root build. */
  module: string | null;
  /** When the report file was written. */
  modifiedAt: string;
  /**
   * `older-than-head`: written before the last commit or checkout, so it may describe other code.
   * `revision-unknown`: written after it, but a report does not record the revision or uncommitted changes.
   */
  freshness: 'older-than-head' | 'revision-unknown';
}

export interface JunitReport {
  file: string;
  cases: JunitCase[];
  passed: number;
  failed: number;
  skipped: number;
  /** The first test suite's name, timestamp and duration (seconds), when the report states them. */
  suite?: string;
  timestamp?: string;
  duration?: number;
  /** Set when Axio found the report in the project rather than the person picking the file. */
  source?: JunitSource;
}

const MAX_CASES = 5000;

function decode(text: string): string {
  return text
    .replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'")
    .replace(/&#(\d+);/g, (_, code: string) => String.fromCodePoint(Number(code)))
    .replace(/&#x([0-9a-f]+);/gi, (_, code: string) => String.fromCodePoint(parseInt(code, 16)))
    .replace(/&amp;/g, '&');
}

function attribute(tag: string, name: string): string | undefined {
  const match = new RegExp(`\\s${name}\\s*=\\s*("([^"]*)"|'([^']*)')`).exec(tag);
  return match ? decode(match[2] ?? match[3] ?? '') : undefined;
}

export function parseJunit(file: string, xml: string): JunitReport {
  const cases: JunitCase[] = [];
  const pattern = /<testcase\b([^>]*?)(\/>|>([\s\S]*?)<\/testcase>)/g;
  let match: RegExpExecArray | null;
  while ((match = pattern.exec(xml)) && cases.length < MAX_CASES) {
    const tag = match[1]!;
    const body = match[3] ?? '';
    const method = attribute(tag, 'name');
    if (!method) continue;
    const owner = attribute(tag, 'classname');
    const name = owner ? `${owner.split('.').at(-1)}.${method}` : method;
    const failure = /<(failure|error)\b([^>]*)/.exec(body);
    const className = owner ? { className: owner } : {};
    if (failure) {
      const message = attribute(failure[2] ?? '', 'message')?.split('\n')[0]?.slice(0, 200);
      cases.push({ name, outcome: 'failed', ...(message ? { message } : {}), ...className });
    } else if (/<skipped\b/.test(body)) {
      cases.push({ name, outcome: 'skipped', ...className });
    } else {
      cases.push({ name, outcome: 'passed', ...className });
    }
  }
  const suite = /<testsuite\b([^>]*)>/.exec(xml)?.[1];
  const suiteName = suite ? attribute(suite, 'name') : undefined;
  const timestamp = suite ? attribute(suite, 'timestamp') : undefined;
  const time = suite ? Number(attribute(suite, 'time')) : Number.NaN;
  return {
    file,
    cases,
    ...(suiteName ? { suite: suiteName.slice(0, 300) } : {}),
    ...(timestamp && /^\d{4}-\d{2}-\d{2}T[\d:.]+Z?$/.test(timestamp) ? { timestamp } : {}),
    ...(Number.isFinite(time) && time >= 0 ? { duration: time } : {}),
    passed: cases.filter(entry => entry.outcome === 'passed').length,
    failed: cases.filter(entry => entry.outcome === 'failed').length,
    skipped: cases.filter(entry => entry.outcome === 'skipped').length,
  };
}

/** The evidence line a mapped test result records. */
export function junitEvidence(report: JunitReport, test: JunitCase): string {
  const outcome = test.outcome === 'passed' ? 'passed' : test.outcome === 'failed' ? `failed${test.message ? ` (${test.message})` : ''}` : 'skipped';
  const base = `JUnit ${test.name} ${outcome} — ${report.file}: ${report.passed} passed, ${report.failed} failed, ${report.skipped} skipped`;
  if (!report.source) return base;
  const when = `report written ${report.source.modifiedAt}`;
  const inModule = report.source.module ? `, module ${report.source.module}` : '';
  const freshness = report.source.freshness === 'older-than-head'
    ? 'older than the last commit or checkout, so it may describe other code'
    : 'revision not recorded in the report';
  return `${base} (found in the project${inModule}; ${when}; ${freshness})`;
}
