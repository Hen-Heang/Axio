import { isExternalId, ProviderError, type AcceptanceCriterion, type ExternalReview, type ExternalTask, type ReviewItem } from './external-task';
import { documentKind, type DocumentKind, type RelatedDocument } from '@/lib/work/documents';

/**
 * Turns results of the WE-ADP `developer` MCP read tools into external tasks.
 *
 * Field names were checked against live responses on 2026-12-17: trdNumber, title,
 * devStatus (WAIT/RUNNING/DONE), dueDate, requestNumber/requestTitle (the DR), repoUrl,
 * branch, revisionRound, planStatus, designView.url; the detail adds purpose, scopeIn,
 * scopeOut, behaviorBefore/After, designRules, riskNote, openQuestion, schemaChange and
 * acceptanceCriteria[{acNumber, givenInput, expected, verifyMethod}]; the review has
 * checks[]/requestCriteria[] with result, resultLabel, evidence, verifiedAt. Older
 * spellings are still accepted, and a missing field stays undefined. Unknown fields are ignored, never
 * guessed at. Lengths are bounded; control characters other than line breaks and tabs
 * are removed.
 */

export const PROVIDER = 'we-adp';

type Bag = Record<string, unknown>;

const MAX_TEXT = 20_000;
const MAX_LINE = 2_000;

function bag(value: unknown): Bag | null {
  return value && typeof value === 'object' && !Array.isArray(value) ? value as Bag : null;
}

export function cleanText(value: unknown, limit = MAX_TEXT): string | undefined {
  if (typeof value === 'number' && Number.isFinite(value)) value = String(value);
  if (typeof value !== 'string') return undefined;
  const text = value.replace(/\r\n?/g, '\n').replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g, '').trim();
  return text ? text.slice(0, limit) : undefined;
}

function pick(source: Bag, keys: readonly string[], limit = MAX_LINE): string | undefined {
  for (const key of keys) {
    const text = cleanText(source[key], limit);
    if (text !== undefined) return text;
  }
  return undefined;
}

/** Only http(s) links are kept; anything else (javascript:, file:) is dropped. */
export function safeUrl(value: unknown): string | undefined {
  const text = cleanText(value, 2048);
  if (!text) return undefined;
  try {
    const url = new URL(text);
    return url.protocol === 'http:' || url.protocol === 'https:' ? url.toString() : undefined;
  } catch {
    return undefined;
  }
}

/**
 * An MCP tools/call result: structuredContent when the server sends it, otherwise the
 * first text block parsed as JSON. Anything else is an invalid response.
 */
export function toolPayload(result: unknown): unknown {
  const value = bag(result);
  if (!value) throw new ProviderError('invalid-response', 'The connection returned something that is not a tool result.');
  if (value['isError'] === true) {
    const text = Array.isArray(value['content']) ? cleanText(bag(value['content'][0])?.['text'], 500) : undefined;
    const notFound = text !== undefined && /not\s*found|없|존재하지/i.test(text);
    throw new ProviderError(notFound ? 'not-found' : 'unavailable', text ? `WE-ADP said: ${text}` : 'WE-ADP reported an error.');
  }
  if (value['structuredContent'] !== undefined) return value['structuredContent'];
  const blocks = Array.isArray(value['content']) ? value['content'] : [];
  for (const block of blocks) {
    const entry = bag(block);
    if (entry?.['type'] !== 'text' || typeof entry['text'] !== 'string') continue;
    try {
      return JSON.parse(entry['text']);
    } catch {
      throw new ProviderError('invalid-response', 'WE-ADP returned text that is not JSON, so it was not read as task data.');
    }
  }
  throw new ProviderError('invalid-response', 'WE-ADP returned no readable content.');
}

/** The first array in a list result: the payload itself, or a known wrapper field. */
function rows(payload: unknown): unknown[] {
  if (Array.isArray(payload)) return payload;
  const value = bag(payload);
  if (!value) throw new ProviderError('invalid-response', 'The TRD list is not a list.');
  for (const key of ['trds', 'items', 'data', 'list', 'content', 'results']) {
    if (Array.isArray(value[key])) return value[key] as unknown[];
  }
  throw new ProviderError('invalid-response', 'The TRD list is not a list.');
}

function givenExpected(given: string | undefined, expected: string | undefined): string | undefined {
  if (!expected) return given;
  return given ? `${given} → ${expected}` : expected;
}

/** The detail's narrative fields, in reading order, each under its own heading. */
const NARRATIVE: readonly [string, string][] = [
  ['purpose', 'Purpose'], ['scopeIn', 'Scope'], ['scopeOut', 'Out of scope'], ['behaviorBefore', 'Before'], ['behaviorAfter', 'After'],
  ['designRules', 'Design rules'], ['designFlow', 'Design flow'], ['schemaChange', 'Schema change'], ['riskNote', 'Risks'], ['openQuestion', 'Open questions'],
];

function narrative(item: Bag): string | undefined {
  const sections = NARRATIVE.flatMap(([key, label]) => {
    const text = cleanText(item[key], MAX_TEXT);
    return text ? [`## ${label}\n${text}`] : [];
  });
  if (sections.length === 0) return undefined;
  // A list row has only the purpose; it is shown plainly.
  if (sections.length === 1 && cleanText(item['purpose'])) return cleanText(item['purpose']);
  return sections.join('\n\n').slice(0, MAX_TEXT);
}

/** "lifecare/ucm" from a repository URL; the host is not part of the name. */
function repositoryPath(url: string | undefined): string | undefined {
  if (!url) return undefined;
  try {
    return new URL(url).pathname.replace(/^\/+|\/+$/g, '').replace(/\.git$/, '') || undefined;
  } catch {
    return undefined;
  }
}

/**
 * Related document numbers, typed by their own prefix. A field's name is only a hint for
 * a number without a known prefix (frdNumber → FRD); requestNumber gives no type.
 */
const DOCUMENT_FIELDS: readonly [string, DocumentKind, string | null][] = [
  ['srtNumber', 'SRT', null], ['sourceNumber', 'related', null], ['requestNumber', 'related', 'requestTitle'],
  ['drNumber', 'DR', 'drTitle'], ['frdNumber', 'FRD', 'frdTitle'], ['frdId', 'FRD', null],
];

function relatedFrom(item: Bag): RelatedDocument[] {
  const found: RelatedDocument[] = [];
  for (const [field, hint, titleField] of DOCUMENT_FIELDS) {
    const id = pick(item, [field], 64);
    if (!id || found.some(document => document.id === id)) continue;
    const byPrefix = documentKind(id);
    const title = titleField ? pick(item, [titleField], 300) : undefined;
    found.push({ kind: byPrefix !== 'related' ? byPrefix : hint, id, ...(title ? { title } : {}) });
  }
  return found;
}

function criteria(value: unknown): AcceptanceCriterion[] {
  if (!Array.isArray(value)) return [];
  const result: AcceptanceCriterion[] = [];
  value.slice(0, 64).forEach((entry, index) => {
    if (typeof entry === 'string') {
      const text = cleanText(entry);
      if (text) result.push({ id: `AC-${String(index + 1).padStart(2, '0')}`, text });
      return;
    }
    const item = bag(entry);
    if (!item) return;
    const id = pick(item, ['acNumber', 'acNo', 'id', 'number', 'code'], 32) ?? `AC-${String(index + 1).padStart(2, '0')}`;
    const given = pick(item, ['givenInput', 'given'], MAX_LINE);
    const expected = pick(item, ['expected', 'expectedResult'], MAX_LINE);
    const verifyMethod = pick(item, ['verifyMethod', 'verification'], MAX_LINE);
    const text = givenExpected(given, expected) ?? pick(item, ['content', 'description', 'text', 'criterion', 'title', 'condition'], MAX_LINE);
    if (!text) return;
    const criterion: AcceptanceCriterion = { id, text };
    if (given) criterion.given = given;
    if (expected) criterion.expected = expected;
    if (verifyMethod) criterion.verifyMethod = verifyMethod;
    result.push(criterion);
  });
  return result;
}

function common(item: Bag): Omit<ExternalTask, 'acceptanceCriteria'> | null {
  const externalId = pick(item, ['trdNumber', 'trdNo', 'trdId', 'number', 'id'], 64);
  if (!externalId || !isExternalId(externalId)) return null;
  const project = bag(item['project']);
  const design = bag(item['designView']);
  const revision = bag(item['revision']);
  const task: Omit<ExternalTask, 'acceptanceCriteria'> = {
    provider: PROVIDER,
    externalId,
    title: pick(item, ['title', 'trdTitle', 'name', 'subject'], 300) ?? externalId,
  };
  const repository = pick(item, ['repoUrl', 'repository', 'repo', 'repositoryName', 'gitRepository'], 300);
  const repoPath = repositoryPath(repository);
  const optional: Record<string, string | undefined> = {
    description: narrative(item) ?? pick(item, ['body', 'description', 'content', 'requirement'], MAX_TEXT),
    status: pick(item, ['devStatus', 'status', 'trdStatus', 'state'], 40),
    externalProjectId: pick(item, ['projectId', 'projectCode', 'systemCode'], 80) ?? (project ? pick(project, ['id', 'code'], 80) : undefined) ?? repoPath,
    externalProjectName: pick(item, ['projectName', 'systemName', 'serviceName'], 120) ?? (project ? pick(project, ['name', 'title'], 120) : undefined) ?? repoPath,
    repository,
    branch: pick(item, ['branch', 'workBranch', 'branchName'], 200),
    requestTitle: pick(item, ['requestTitle'], 300),
    planStatus: pick(item, ['planStatus'], 40),
    revisionRound: pick(item, ['revisionRound'], 20) ?? (revision ? pick(revision, ['round', 'revisionRound'], 20) : undefined),
    revisionReason: revision ? pick(revision, ['reason', 'content', 'description'], MAX_LINE) : undefined,
    dueDate: pick(item, ['dueDate', 'deadline', 'endDate'], 40),
    originalUrl: safeUrl(item['url']) ?? safeUrl(item['link']) ?? (design ? safeUrl(design['url']) : undefined),
    updatedAt: pick(item, ['updatedAt', 'modifiedAt', 'lastModified'], 40),
  };
  const documents = relatedFrom(item);
  if (documents.length) task.documents = documents;
  for (const [key, value] of Object.entries(optional)) {
    if (value !== undefined) (task as Bag)[key] = value;
  }
  return task;
}

/** list_my_trds: rows without a usable TRD number are skipped, not invented. */
export function parseTaskList(payload: unknown): { tasks: ExternalTask[]; skipped: number } {
  const list = rows(payload);
  const tasks: ExternalTask[] = [];
  const seen = new Set<string>();
  let skipped = 0;
  for (const entry of list.slice(0, 500)) {
    const item = bag(entry);
    const task = item && common(item);
    if (!task || seen.has(task.externalId)) {
      skipped += 1;
      continue;
    }
    seen.add(task.externalId);
    tasks.push({ ...task, acceptanceCriteria: criteria(item['acceptanceCriteria']) });
  }
  return { tasks, skipped };
}

/** get_trd: one TRD with its acceptance criteria. */
export function parseTask(payload: unknown): ExternalTask {
  const value = bag(payload);
  const item = value && (bag(value['trd']) ?? value);
  const task = item && common(item);
  if (!task) throw new ProviderError('invalid-response', 'The TRD has no readable TRD number.');
  return { ...task, acceptanceCriteria: criteria(item['acceptanceCriteria'] ?? item['completionCriteria']) };
}

function reviewItems(value: unknown, scope: NonNullable<ReviewItem['scope']>, fallbackVerdict?: string): ReviewItem[] {
  if (!Array.isArray(value)) return [];
  const result: ReviewItem[] = [];
  for (const entry of value.slice(0, 64)) {
    const item = bag(entry);
    if (!item) {
      const text = cleanText(entry);
      if (text) result.push({ text, scope, ...(fallbackVerdict ? { verdict: fallbackVerdict } : {}) });
      continue;
    }
    const text = givenExpected(pick(item, ['givenInput', 'given']), pick(item, ['expected', 'expectedResult']))
      ?? pick(item, ['content', 'description', 'text', 'criterion', 'title', 'comment']);
    if (!text) continue;
    const review: ReviewItem = { text, scope };
    const criterionId = pick(item, ['acNumber', 'criterionId', 'acNo'], 32) ?? (scope === 'request' ? pick(item, ['label'], 32) : undefined);
    const verdict = pick(item, ['result', 'verdict', 'status', 'pass'], 20) ?? fallbackVerdict;
    const reason = pick(item, ['reason', 'evidence', 'detail', 'note']);
    const label = pick(item, ['resultLabel'], 40);
    const at = pick(item, ['verifiedAt', 'checkedAt'], 40);
    if (criterionId) review.criterionId = criterionId;
    if (verdict) review.verdict = verdict;
    if (reason) review.reason = reason;
    if (label) review.label = label;
    if (at) review.at = at;
    result.push(review);
  }
  return result;
}

/** get_trd_review: request-level failures, per-criterion checks and the rework text. */
export function parseReview(payload: unknown): ExternalReview | null {
  const value = bag(payload);
  if (!value) return null;
  const items = [
    ...reviewItems(value['requestCriteria'], 'request'),
    ...reviewItems(value['checks'], 'criterion'),
    ...reviewItems(value['securityReview'] ?? value['security'], 'security', 'SECURITY'),
  ];
  const reworkPrompt = pick(value, ['reworkPrompt'], MAX_TEXT);
  const counts = bag(value['summary']);
  const summary: NonNullable<ExternalReview['summary']> = {};
  if (counts) {
    for (const key of ['total', 'passed', 'failed', 'pending', 'criteriaFailed', 'securityFixes'] as const) {
      const count = counts[key];
      if (typeof count === 'number' && Number.isInteger(count) && count >= 0 && count < 100_000) summary[key] = count;
    }
  }
  const hasSummary = Object.keys(summary).length > 0;
  if (items.length === 0 && !reworkPrompt && !hasSummary) return null;
  return { items, ...(hasSummary ? { summary } : {}), ...(reworkPrompt ? { reworkPrompt } : {}) };
}
