/**
 * Issues: an optional local grouping of a TRD's acceptance criteria, so a long TRD can be
 * worked one piece at a time. Pure, so the rules are tested apart from the page.
 *
 * - The grouping is local to Axio and never sent to WE-ADP.
 * - The original criteria (ids, wording, source) are never changed: an issue only lists ids.
 * - A suggested grouping is a proposal; nothing is saved until the person confirms it.
 * - Every criterion is in exactly one issue. Criteria added later show as unassigned.
 * - Issue progress is the person's own marker. It is kept apart from verification: an
 *   issue marked done does not verify a criterion, and only recorded evidence does.
 */

export const ISSUE_PROGRESS = ['todo', 'in-progress', 'done'] as const;
export type IssueProgress = (typeof ISSUE_PROGRESS)[number];
export const ISSUE_PROGRESS_LABEL: Record<IssueProgress, string> = { todo: 'To do', 'in-progress': 'In progress', done: 'Done' };

export interface WorkIssue {
  id: string;
  title: string;
  /** Acceptance criterion ids, in the order the TRD lists them. */
  criteria: string[];
  /** Repository-relative paths the person attached as relevant. Never read by Axio. */
  files: string[];
  progress: IssueProgress;
}

export interface WorkIssues {
  issues: WorkIssue[];
  /** The issue being worked on; resumed when the workspace opens again. */
  current: string | null;
  confirmedAt: string;
}

export const MAX_ISSUES = 40;
export const MAX_FILES_PER_ISSUE = 20;
const MAX_TITLE = 80;

interface Criterion { id: string; text: string }

/** A stored grouping, checked before use: an unreadable one is treated as none. */
export function storedIssues(value: WorkIssues | null | undefined): WorkIssues | null {
  return value && Array.isArray(value.issues) && value.issues.every(issue => issue && typeof issue.title === 'string' && Array.isArray(issue.criteria) && Array.isArray(issue.files)) ? value : null;
}

/* ---------------------------------------------------------------- suggestion */

const STOP = new Set([
  // English
  'the', 'and', 'for', 'with', 'when', 'that', 'this', 'from', 'are', 'is', 'be', 'should', 'must', 'can', 'not', 'into', 'its', 'all', 'any', 'each', 'has', 'have', 'will', 'shown', 'show', 'displayed', 'display', 'user', 'page', 'screen', 'click', 'clicked', 'value', 'case',
  // Korean particles and generic words (checked after particle stripping)
  '경우', '시', '및', '또는', '해당', '있는', '없는', '되어야', '한다', '된다', '합니다', '됩니다', '표시', '노출', '화면', '사용자', '클릭', '확인', '정상', '동작', '기능', '처리', '항목', '이상', '이하', '기존', '수정', '변경', '적용', '추가', '내용', '문구', '버튼',
]);
const PARTICLE = /(은|는|이|가|을|를|에|에서|에게|의|로|으로|와|과|도|만|까지|부터|시)$/;

/** Words that say what a criterion is about, lowercased, particles stripped. */
export function topicWords(text: string): string[] {
  const words = text.toLowerCase().normalize('NFC').split(/[^\p{L}\p{N}]+/u).filter(Boolean);
  const out = new Set<string>();
  for (const raw of words) {
    const word = /\p{Script=Hangul}/u.test(raw) && raw.length > 2 ? raw.replace(PARTICLE, '') : raw;
    if (word.length < 2 || STOP.has(word) || /^\d+$/.test(word)) continue;
    out.add(word);
  }
  return [...out];
}

/**
 * Proposes a grouping from the criteria's own words: criteria that share a distinctive
 * word go together. Deterministic and local (no AI); always shown for the person to edit.
 */
export function suggestIssues(criteria: readonly Criterion[]): WorkIssue[] {
  if (criteria.length === 0) return [];
  const words = criteria.map(criterion => topicWords(criterion.text));
  const frequency = new Map<string, number>();
  for (const list of words) for (const word of list) frequency.set(word, (frequency.get(word) ?? 0) + 1);
  // A shared word is distinctive when it joins some criteria but not most of them.
  const limit = Math.max(2, Math.floor(criteria.length * 0.5));
  const distinctive = (word: string) => { const count = frequency.get(word) ?? 0; return count >= 2 && count <= limit; };

  // Union criteria sharing a distinctive word.
  const parent = criteria.map((_, index) => index);
  const find = (index: number): number => (parent[index] === index ? index : (parent[index] = find(parent[index]!)));
  const owner = new Map<string, number>();
  for (const [index, list] of words.entries()) {
    for (const word of list) {
      if (!distinctive(word)) continue;
      const earlier = owner.get(word);
      if (earlier === undefined) owner.set(word, index);
      else parent[find(index)] = find(earlier);
    }
  }

  const groups = new Map<number, number[]>();
  for (const index of criteria.keys()) {
    const root = find(index);
    groups.set(root, [...(groups.get(root) ?? []), index]);
  }

  const issues: WorkIssue[] = [];
  for (const members of [...groups.values()].sort((a, b) => a[0]! - b[0]!)) {
    const title = titleFor(members.map(index => words[index]!), members.map(index => criteria[index]!.text));
    issues.push({ id: `issue-${issues.length + 1}`, title, criteria: members.map(index => criteria[index]!.id), files: [], progress: 'todo' });
  }
  return issues.slice(0, MAX_ISSUES).length === issues.length ? issues : mergeTail(issues);
}

function titleFor(lists: string[][], texts: string[]): string {
  if (lists.length > 1) {
    const counts = new Map<string, number>();
    for (const list of lists) for (const word of list) counts.set(word, (counts.get(word) ?? 0) + 1);
    const [best] = [...counts.entries()].filter(([, count]) => count > 1).sort((a, b) => b[1] - a[1] || b[0].length - a[0].length);
    if (best) return best[0].slice(0, MAX_TITLE);
  }
  const first = texts[0]!.replace(/\s+/g, ' ').trim();
  return first.length > 40 ? `${first.slice(0, 39)}…` : first;
}

/** Keeps a suggestion within MAX_ISSUES by folding the remainder into one issue. */
function mergeTail(issues: WorkIssue[]): WorkIssue[] {
  const kept = issues.slice(0, MAX_ISSUES - 1);
  const rest = issues.slice(MAX_ISSUES - 1);
  kept.push({ id: `issue-${MAX_ISSUES}`, title: 'Other criteria', criteria: rest.flatMap(issue => issue.criteria), files: [], progress: 'todo' });
  return kept;
}

/* ---------------------------------------------------------------- validation */

const ISSUE_ID = /^issue-[a-z0-9-]{1,32}$/;

function isRepositoryPath(value: unknown): value is string {
  if (typeof value !== 'string' || value.length === 0 || value.length > 400) return false;
  if (value.startsWith('/') || /^[a-z]:/i.test(value) || value.includes('\\') || value.includes('\0')) return false;
  return value.split('/').every(part => part !== '' && part !== '.' && part !== '..');
}

/**
 * Checks a grouping the browser sends against the TRD's current criteria. Every current
 * criterion must be in exactly one issue; unknown ids are refused.
 */
export function validateIssues(input: unknown, criteria: readonly Criterion[], now: string): { ok: true; value: WorkIssues } | { ok: false; message: string } {
  if (!input || typeof input !== 'object' || Array.isArray(input)) return { ok: false, message: 'Send issues as an object.' };
  const raw = input as { issues?: unknown; current?: unknown };
  if (!Array.isArray(raw.issues) || raw.issues.length === 0 || raw.issues.length > MAX_ISSUES) return { ok: false, message: `Group the criteria into 1 to ${MAX_ISSUES} issues.` };
  const known = new Set(criteria.map(criterion => criterion.id));
  const order = new Map(criteria.map((criterion, index) => [criterion.id, index]));
  const seen = new Set<string>();
  const ids = new Set<string>();
  const issues: WorkIssue[] = [];
  for (const entry of raw.issues) {
    if (!entry || typeof entry !== 'object') return { ok: false, message: 'An issue is not valid.' };
    const issue = entry as Record<string, unknown>;
    if (typeof issue['id'] !== 'string' || !ISSUE_ID.test(issue['id']) || ids.has(issue['id'])) return { ok: false, message: 'Each issue needs its own id.' };
    const title = typeof issue['title'] === 'string' ? issue['title'].replace(/\s+/g, ' ').trim() : '';
    if (!title || title.length > MAX_TITLE) return { ok: false, message: `Name each issue in 1 to ${MAX_TITLE} characters.` };
    if (!Array.isArray(issue['criteria']) || issue['criteria'].length === 0) return { ok: false, message: `“${title}” has no criteria. Remove it or move criteria into it.` };
    for (const id of issue['criteria']) {
      if (typeof id !== 'string' || !known.has(id)) return { ok: false, message: 'An issue names a criterion this TRD does not have.' };
      if (seen.has(id)) return { ok: false, message: `${id} is in more than one issue.` };
      seen.add(id);
    }
    const files = issue['files'] === undefined ? [] : issue['files'];
    if (!Array.isArray(files) || files.length > MAX_FILES_PER_ISSUE || !files.every(isRepositoryPath)) return { ok: false, message: `Attach up to ${MAX_FILES_PER_ISSUE} repository-relative file paths per issue.` };
    const progress = issue['progress'] ?? 'todo';
    if (!(ISSUE_PROGRESS as readonly unknown[]).includes(progress)) return { ok: false, message: 'Issue progress is To do, In progress or Done.' };
    ids.add(issue['id']);
    issues.push({
      id: issue['id'], title,
      criteria: [...issue['criteria'] as string[]].sort((a, b) => order.get(a)! - order.get(b)!),
      files: [...new Set(files as string[])],
      progress: progress as IssueProgress,
    });
  }
  const missing = criteria.filter(criterion => !seen.has(criterion.id)).map(criterion => criterion.id);
  if (missing.length) return { ok: false, message: `Every criterion needs an issue. Not grouped: ${missing.join(', ')}.` };
  const current = raw.current === null || raw.current === undefined ? null : raw.current;
  if (current !== null && (typeof current !== 'string' || !ids.has(current))) return { ok: false, message: 'The current issue is not one of the issues.' };
  return { ok: true, value: { issues, current: current as string | null, confirmedAt: now } };
}

/* ---------------------------------------------------------------- progress */

export type CriterionState = 'verified' | 'failed' | 'blocked' | 'needs-reverify' | 'unverified';

export interface IssueStatus {
  issue: WorkIssue;
  verified: number;
  total: number;
  /** Criteria without a current passing result. */
  remaining: string[];
}

/** Where each issue stands, from the person's marker and the criteria's own verification. */
export function issueStatuses(issues: WorkIssues, states: Readonly<Record<string, CriterionState>>): IssueStatus[] {
  return issues.issues.map(issue => {
    const remaining = issue.criteria.filter(id => states[id] !== 'verified');
    return { issue, verified: issue.criteria.length - remaining.length, total: issue.criteria.length, remaining };
  });
}

/** Criteria the TRD has now that no issue lists (added after the grouping was confirmed). */
export function unassignedCriteria(issues: WorkIssues, criteria: readonly Criterion[]): string[] {
  const grouped = new Set(issues.issues.flatMap(issue => issue.criteria));
  return criteria.filter(criterion => !grouped.has(criterion.id)).map(criterion => criterion.id);
}

/** The issue to resume: the current one, else the first not done. */
export function resumeIssue(issues: WorkIssues): WorkIssue | null {
  return issues.issues.find(issue => issue.id === issues.current) ?? issues.issues.find(issue => issue.progress !== 'done') ?? null;
}

/** The next issue after `from` that is not done, wrapping around; null when all are done. */
export function nextIncompleteIssue(issues: WorkIssues, from: string | null): WorkIssue | null {
  const list = issues.issues;
  const start = Math.max(0, list.findIndex(issue => issue.id === from));
  for (let step = 1; step <= list.length; step += 1) {
    const candidate = list[(start + step) % list.length]!;
    if (candidate.progress !== 'done' && candidate.id !== from) return candidate;
  }
  return null;
}

/** Drops criteria the TRD no longer has, and issues left empty. Ids and wording are untouched. */
export function pruneIssues(issues: WorkIssues, criteria: readonly Criterion[]): WorkIssues {
  const known = new Set(criteria.map(criterion => criterion.id));
  const kept = issues.issues.map(issue => ({ ...issue, criteria: issue.criteria.filter(id => known.has(id)) })).filter(issue => issue.criteria.length > 0);
  return { ...issues, issues: kept, current: kept.some(issue => issue.id === issues.current) ? issues.current : null };
}
