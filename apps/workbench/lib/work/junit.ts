/**
 * Reads a JUnit XML report (Gradle's build/test-results, Maven's surefire-reports) as
 * text. Nothing in it runs: only <testcase> elements and their outcome are read, with
 * XML entities decoded. The person picks the file; Axio never searches a repository for
 * reports and never runs a build to produce one.
 */
export type JunitOutcome = 'passed' | 'failed' | 'skipped';

export interface JunitCase {
  /** "ClassName.method", as the report names it. */
  name: string;
  outcome: JunitOutcome;
  /** The failure message's first line, when it failed. */
  message?: string;
}

export interface JunitReport {
  file: string;
  cases: JunitCase[];
  passed: number;
  failed: number;
  skipped: number;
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
    if (failure) {
      const message = attribute(failure[2] ?? '', 'message')?.split('\n')[0]?.slice(0, 200);
      cases.push({ name, outcome: 'failed', ...(message ? { message } : {}) });
    } else if (/<skipped\b/.test(body)) {
      cases.push({ name, outcome: 'skipped' });
    } else {
      cases.push({ name, outcome: 'passed' });
    }
  }
  return {
    file,
    cases,
    passed: cases.filter(entry => entry.outcome === 'passed').length,
    failed: cases.filter(entry => entry.outcome === 'failed').length,
    skipped: cases.filter(entry => entry.outcome === 'skipped').length,
  };
}

/** The evidence line a mapped test result records. */
export function junitEvidence(report: JunitReport, test: JunitCase): string {
  const outcome = test.outcome === 'passed' ? 'passed' : test.outcome === 'failed' ? `failed${test.message ? ` (${test.message})` : ''}` : 'skipped';
  return `JUnit ${test.name} ${outcome} — ${report.file}: ${report.passed} passed, ${report.failed} failed, ${report.skipped} skipped`;
}
