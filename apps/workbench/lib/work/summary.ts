import { ENVIRONMENT_LABEL, currentEvidence, effectiveState, readiness, requiredEnvironment, type CriterionRef, type ResultMap, type RevisionSince } from './verification';

/**
 * A work-progress summary draft built only from what Axio recorded: the criteria, the
 * results a person set and the evidence they attached, and the person's own notes.
 * No sentence claims work or a test result that is not in those records. The draft
 * is text for the person to edit and copy; Axio never sends it anywhere.
 */

export type SummaryLanguage = 'ko' | 'en';

/**
 * Quick update: about five short lines for a chat message (the default). Review
 * request: what changed, the evidence and the risks, asking for review. Detailed report:
 * every criterion with its result.
 */
export const SUMMARY_FORMATS = ['quick', 'review', 'detailed'] as const;
export type SummaryFormat = (typeof SUMMARY_FORMATS)[number];
export const SUMMARY_FORMAT_LABEL: Record<SummaryFormat, string> = { quick: 'Quick update', review: 'Review request', detailed: 'Detailed report' };

export interface SummaryInput {
  externalId: string;
  title: string;
  criteria: readonly CriterionRef[];
  results: ResultMap;
  /** When each criterion's revision became current; evidence from before it is history, never reported. */
  since?: RevisionSince;
  /** The person's own notes about what was done, used verbatim. */
  notes?: string;
  /** Changed file count from Git, when it was observed. */
  changedFiles?: number;
  /** Changed paths from Git, when they were observed (at most the first few are listed). */
  changedPaths?: readonly string[];
  /** The current working-tree fingerprint, when read: local checks of older code are not reported as passing. */
  worktree?: string | null;
  unresolvedReview?: number;
  /** The module the work is in, when mapped. */
  module?: string | null;
}

const WORDS = {
  ko: {
    heading: (id: string, title: string) => `[${id}] ${title} 개발 진행 상황`,
    work: '작업 내용', tests: '테스트 결과', remaining: '남은 작업',
    noNotes: '(작업 내용을 직접 적어 주세요. 기록된 메모가 없습니다.)',
    files: (n: number) => `변경 파일 ${n}건 (Git 기준)`,
    passed: (id: string, text: string) => `${id} 확인 완료: ${text}`,
    failed: (id: string, text: string) => `${id} 실패: ${text}`,
    blocked: (id: string, text: string, why: string) => `${id} 진행 불가: ${text}${why ? ` (사유: ${why})` : ''}`,
    na: (id: string, why: string) => `${id} 해당 없음${why ? ` (사유: ${why})` : ''}`,
    untested: (id: string, text: string) => `${id} 미확인: ${text}`,
    reverify: (id: string, text: string) => `${id} 요구사항 변경으로 재확인 필요: ${text}`,
    noResults: '기록된 확인 결과가 없습니다.',
    review: (n: number) => `리뷰 지적 ${n}건 미반영`,
    ready: '모든 완료 조건이 확인되었습니다. 리뷰 요청 전 최종 확인 바랍니다.',
    none: '없음',
  },
  en: {
    heading: (id: string, title: string) => `[${id}] ${title}: progress`,
    work: 'Work done', tests: 'Test results', remaining: 'Remaining',
    noNotes: '(Describe the work yourself. No notes were recorded.)',
    files: (n: number) => `${n} changed file${n === 1 ? '' : 's'} (from Git)`,
    passed: (id: string, text: string) => `${id} verified: ${text}`,
    failed: (id: string, text: string) => `${id} failed: ${text}`,
    blocked: (id: string, text: string, why: string) => `${id} blocked: ${text}${why ? ` (reason: ${why})` : ''}`,
    na: (id: string, why: string) => `${id} not applicable${why ? ` (reason: ${why})` : ''}`,
    untested: (id: string, text: string) => `${id} not yet verified: ${text}`,
    reverify: (id: string, text: string) => `${id} needs re-verification after a requirement change: ${text}`,
    noResults: 'No verification results recorded.',
    review: (n: number) => `${n} review item${n === 1 ? '' : 's'} not addressed`,
    ready: 'Every acceptance criterion is verified. Do a final check before requesting review.',
    none: 'None',
  },
} as const;

interface Tally { passed: number; failed: number; blocked: number; open: number; reverify: number; total: number; evidence: string[]; blockers: string[] }

function tally(input: SummaryInput): Tally {
  const result: Tally = { passed: 0, failed: 0, blocked: 0, open: 0, reverify: 0, total: input.criteria.length, evidence: [], blockers: [] };
  for (const criterion of input.criteria) {
    const recorded = input.results[criterion.id];
    const state = effectiveState(recorded, criterion, input.since?.[criterion.id], input.worktree);
    if (state === 'passed' || state === 'not-applicable') result.passed += 1;
    else if (state === 'failed') result.failed += 1;
    else if (state === 'blocked') { result.blocked += 1; if (recorded?.note) result.blockers.push(recorded.note); }
    else if (state === 'needs-reverify') result.reverify += 1;
    else result.open += 1;
    // Only evidence for the current requirement is reported; earlier evidence is history.
    const last = currentEvidence(recorded, criterion, input.since?.[criterion.id], input.worktree).at(-1);
    if (state === 'passed' && last) result.evidence.push(`${criterion.id}: ${last.text}${last.environment ? ` (${ENVIRONMENT_LABEL[last.environment]})` : ''}`);
  }
  return result;
}

const SHORT = {
  ko: {
    hello: (id: string) => `[${id}] 진행 상황 공유드립니다.`,
    askReview: (id: string, title: string) => `[${id}] ${title} 리뷰 요청드립니다.`,
    noNotes: '작업 내용을 직접 적어 주세요.',
    noTests: '아직 기록된 확인 결과가 없습니다.',
    tests: (t: Tally) => `완료 조건 ${t.total}건 중 ${t.passed}건 확인했습니다${t.failed ? `, ${t.failed}건은 실패했습니다` : ''}.`,
    blocked: (t: Tally) => `${t.blocked}건은 진행하지 못했습니다${t.blockers[0] ? ` (${t.blockers[0]})` : ''}.`,
    nextFailed: '실패한 항목을 수정한 뒤 다시 확인하겠습니다.',
    nextBlocked: '환경 확인 후 추가 검증하겠습니다.',
    nextOpen: (n: number) => `남은 ${n}건을 이어서 확인하겠습니다.`,
    nextReview: (n: number) => `리뷰 지적 ${n}건을 반영하겠습니다.`,
    nextReady: '리뷰 요청 전 최종 확인하겠습니다.',
    implemented: '구현 내용', modules: '변경 범위', evidence: '테스트 근거', risks: '남은 위험', request: '검토 부탁드립니다.',
    module: (name: string) => `모듈 ${name}`, files: (n: number) => `변경 파일 ${n}건`, unknownScope: '변경 범위를 직접 적어 주세요.',
    risk: (t: Tally, review: number) => [t.failed ? `실패 ${t.failed}건` : '', t.blocked ? `진행 불가 ${t.blocked}건` : '', t.open ? `미확인 ${t.open}건` : '', t.reverify ? `재확인 필요 ${t.reverify}건` : '', review ? `리뷰 지적 미반영 ${review}건` : ''].filter(Boolean).join(', ') || '확인된 위험 없음',
  },
  en: {
    hello: (id: string) => `[${id}] Progress update.`,
    askReview: (id: string, title: string) => `[${id}] ${title}: review request.`,
    noNotes: 'Describe the work yourself.',
    noTests: 'No verification results recorded yet.',
    tests: (t: Tally) => `${t.passed} of ${t.total} acceptance criteria verified${t.failed ? `, ${t.failed} failed` : ''}.`,
    blocked: (t: Tally) => `${t.blocked} blocked${t.blockers[0] ? ` (${t.blockers[0]})` : ''}.`,
    nextFailed: 'Next: fix the failed items and verify again.',
    nextBlocked: 'Next: verify further once the environment is available.',
    nextOpen: (n: number) => `Next: verify the remaining ${n}.`,
    nextReview: (n: number) => `Next: address ${n} review item${n === 1 ? '' : 's'}.`,
    nextReady: 'Next: final check before requesting review.',
    implemented: 'Implementation', modules: 'Scope', evidence: 'Test evidence', risks: 'Remaining risks', request: 'Please review.',
    module: (name: string) => `module ${name}`, files: (n: number) => `${n} changed file${n === 1 ? '' : 's'}`, unknownScope: 'Describe the scope yourself.',
    risk: (t: Tally, review: number) => [t.failed ? `${t.failed} failed` : '', t.blocked ? `${t.blocked} blocked` : '', t.open ? `${t.open} not verified` : '', t.reverify ? `${t.reverify} to re-verify` : '', review ? `${review} review item${review === 1 ? '' : 's'} open` : ''].filter(Boolean).join(', ') || 'none found',
  },
} as const;

/** The first line of the person's notes: a quick update says what was done, in their words. */
function firstLine(notes: string | undefined): string | null {
  return notes?.trim().split(/\r?\n/).find(line => line.trim())?.trim().replace(/^[-*]\s*/, '') ?? null;
}

function quickUpdate(input: SummaryInput, language: SummaryLanguage): string {
  const w = SHORT[language];
  const t = tally(input);
  const review = input.unresolvedReview ?? 0;
  const anyResult = t.passed + t.failed + t.blocked + t.reverify > 0;
  const lines = [
    firstLine(input.notes) ?? w.noNotes,
    anyResult ? w.tests(t) : w.noTests,
    t.blocked ? w.blocked(t) : null,
    t.failed ? w.nextFailed : t.blocked ? w.nextBlocked : review ? w.nextReview(review) : t.open + t.reverify ? w.nextOpen(t.open + t.reverify) : t.total ? w.nextReady : null,
  ].filter((line): line is string => !!line).slice(0, 4);
  return [w.hello(input.externalId), '', ...lines.map(line => `- ${line}`)].join('\n');
}

/**
 * 리뷰 요청서: the Korean review request, in the order reviewers read it. Every line comes
 * from Git or recorded evidence; what is not recorded is said to be unverified, never passed.
 */
function reviewRequestKo(input: SummaryInput): string {
  const t = tally(input);
  const review = input.unresolvedReview ?? 0;
  const paths = input.changedPaths ?? [];
  const shown = paths.slice(0, 10);
  const unverified: string[] = [];
  const confirm: string[] = [];
  for (const criterion of input.criteria) {
    const recorded = input.results[criterion.id];
    const state = effectiveState(recorded, criterion, input.since?.[criterion.id], input.worktree);
    if (state === 'passed' || state === 'not-applicable') continue;
    const label = state === 'failed' ? '실패' : state === 'blocked' ? `진행 불가${recorded?.note ? `: ${recorded.note}` : ''}` : state === 'needs-reverify' ? '재확인 필요' : '미확인';
    unverified.push(`${criterion.id} (${label}) ${criterion.text}`);
    if (requiredEnvironment(criterion) === 'production') confirm.push(`${criterion.id}: 운영 환경 확인 필요 (로컬 확인으로 대체 불가)`);
  }
  if (review) confirm.push(`리뷰 지적 미반영 ${review}건`);
  const list = (lines: readonly string[], empty: string) => (lines.length ? lines.map(line => `  - ${line}`) : [`  - ${empty}`]);
  return [
    `[${input.externalId}] ${input.title}`,
    '',
    '■ TRD ID',
    `  - ${input.externalId}${input.module ? ` (모듈 ${input.module})` : ''}`,
    '■ 변경 내용',
    ...list(input.notes?.trim() ? input.notes.trim().split(/\r?\n/).map(line => line.replace(/^[-*]\s*/, '')).filter(Boolean) : [], '(변경 내용을 직접 적어 주세요. 기록된 메모가 없습니다.)'),
    '■ 수정 파일',
    ...(paths.length
      ? [...list(shown, ''), ...(paths.length > shown.length ? [`  - … 외 ${paths.length - shown.length}건`] : [])]
      : typeof input.changedFiles === 'number'
        ? [`  - ${input.changedFiles ? `변경 파일 ${input.changedFiles}건 (Git 기준)` : '변경 파일 없음 (Git 기준)'}`]
        : ['  - (Git 변경 사항을 읽지 못했습니다. 직접 확인해 주세요.)']),
    '■ 테스트 결과',
    ...list(t.evidence, '기록된 확인 결과가 없습니다.'),
    `  - 완료 조건 ${t.total}건 중 ${t.passed}건 확인`,
    '■ 미검증 항목',
    ...list(unverified, '없음'),
    '■ 확인 필요 사항',
    ...list(confirm, '없음'),
    '■ 리뷰 요청',
    `  - ${unverified.length || review ? '미검증 항목이 남아 있습니다. 확인 범위를 참고하여 검토 부탁드립니다.' : '검토 부탁드립니다.'}`,
  ].join('\n');
}

function reviewRequest(input: SummaryInput, language: SummaryLanguage): string {
  if (language === 'ko') return reviewRequestKo(input);
  const w = SHORT[language];
  const t = tally(input);
  const scope = [input.module ? w.module(input.module) : '', typeof input.changedFiles === 'number' ? w.files(input.changedFiles) : '', ...(input.changedPaths ?? []).slice(0, 10)].filter(Boolean).join(', ');
  const evidence = t.evidence.slice(0, 5);
  return [
    w.askReview(input.externalId, input.title),
    '',
    `- ${w.implemented}: ${input.notes?.trim() ? input.notes.trim().split(/\r?\n/).join(' ') : w.noNotes}`,
    `- ${w.modules}: ${scope || w.unknownScope}`,
    `- ${w.evidence}: ${t.passed + t.failed + t.blocked ? w.tests(t) : w.noTests}`,
    ...evidence.map(line => `  ${line}`),
    t.evidence.length > evidence.length ? `  … +${t.evidence.length - evidence.length}` : null,
    `- ${w.risks}: ${w.risk(t, input.unresolvedReview ?? 0)}`,
    '',
    w.request,
  ].filter((line): line is string => line !== null).join('\n');
}

export function summaryDraft(input: SummaryInput, language: SummaryLanguage, format: SummaryFormat = 'detailed'): string {
  if (format === 'quick') return quickUpdate(input, language);
  if (format === 'review') return reviewRequest(input, language);
  const w = WORDS[language];
  const tests: string[] = [];
  const remaining: string[] = [];
  for (const criterion of input.criteria) {
    const result = input.results[criterion.id];
    const state = effectiveState(result, criterion, input.since?.[criterion.id], input.worktree);
    const why = result?.note ?? '';
    if (state === 'passed') tests.push(w.passed(criterion.id, criterion.text));
    else if (state === 'not-applicable') tests.push(w.na(criterion.id, why));
    else if (state === 'failed') { tests.push(w.failed(criterion.id, criterion.text)); remaining.push(w.failed(criterion.id, criterion.text)); }
    else if (state === 'blocked') { tests.push(w.blocked(criterion.id, criterion.text, why)); remaining.push(w.blocked(criterion.id, criterion.text, why)); }
    else if (state === 'needs-reverify') remaining.push(w.reverify(criterion.id, criterion.text));
    else remaining.push(w.untested(criterion.id, criterion.text));
  }
  if (input.unresolvedReview) remaining.push(w.review(input.unresolvedReview));
  const status = readiness(input.criteria, input.results, input.unresolvedReview ?? 0, input.since, input.worktree);
  const work = [input.notes?.trim() || w.noNotes];
  if (typeof input.changedFiles === 'number') work.push(w.files(input.changedFiles));

  const section = (title: string, lines: string[]) => [`- ${title}`, ...lines.flatMap(line => line.split('\n')).map(line => `  ${line}`)].join('\n');
  return [
    w.heading(input.externalId, input.title),
    '',
    section(w.work, work),
    '',
    section(w.tests, tests.length ? tests : [w.noResults]),
    '',
    section(w.remaining, remaining.length ? remaining : [status.ready ? w.ready : w.none]),
  ].join('\n');
}
