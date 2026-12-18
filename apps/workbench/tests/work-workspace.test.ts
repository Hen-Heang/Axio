import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtemp, realpath, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { WorkbenchStore } from '../lib/server/store';
import { WorkService } from '../lib/server/work/service';
import { WorkStore } from '../lib/server/work/work-store';
import test from 'node:test';
import { nextIncompleteIssue, pruneIssues, resumeIssue, suggestIssues, topicWords, unassignedCriteria, validateIssues, issueStatuses, storedIssues, type WorkIssues } from '../lib/work/issues';
import { applyResult, codeUnchanged, effectiveState, readiness, requiredEnvironment, staleByCode, textHash, type CriterionResult } from '../lib/work/verification';
import { summaryDraft } from '../lib/work/summary';
import { clearDisplayGitReads, displayGitClient, DISPLAY_TTL_MS, forgetDisplayGitReads } from '../lib/server/git-reads';
import { taskNextStep } from '../components/work/task-drawer';
import { trdRow } from '../lib/server/work/rows';
import type { GitClient } from '@ax-harness/core';
import type { WorkRecord } from '../lib/work/types';

/* The Work workspace: issues, environment-aware verification, the Korean review request,
 * shared git reads and one-click resume. Synthetic data only. */

const NOW = '2026-12-18T09:00:00.000Z';

// A synthetic TRD shaped like a real one: several topics, Korean wording.
const CRITERIA = [
  { id: 'AC-01', text: '공지사항 목록에 신규 공지가 표시된다' },
  { id: 'AC-02', text: 'FAQ 카테고리를 선택하면 FAQ 목록이 필터링된다' },
  { id: 'AC-03', text: '메인 슬라이더 이미지가 자동으로 넘어간다' },
  { id: 'AC-04', text: '입력창 포커스 시 테두리 색상이 바뀐다' },
  { id: 'AC-05', text: '입력창 포커스 해제 시 원래 색상으로 돌아온다' },
  { id: 'AC-06', text: 'FAQ 답변을 펼치면 FAQ 내용 전체가 보인다' },
  { id: 'AC-07', text: '운영 환경에서 식단 링크가 새 창으로 열린다' },
];

// ---- issues ----

test('topic words drop Korean particles and generic words', () => {
  assert.deepEqual(topicWords('입력창 포커스 시 테두리 색상이 바뀐다').includes('색상'), true);
  assert.equal(topicWords('사용자 화면 확인').length, 0);
});

test('a suggestion puts every criterion in exactly one issue and groups shared topics', () => {
  const issues = suggestIssues(CRITERIA);
  const ids = issues.flatMap(issue => issue.criteria);
  assert.deepEqual([...ids].sort(), CRITERIA.map(criterion => criterion.id).sort());
  assert.equal(new Set(ids).size, ids.length);
  const faq = issues.find(issue => issue.criteria.includes('AC-02'))!;
  assert.ok(faq.criteria.includes('AC-06'), 'FAQ criteria are grouped');
  const focus = issues.find(issue => issue.criteria.includes('AC-04'))!;
  assert.ok(focus.criteria.includes('AC-05'), 'input focus criteria are grouped');
  // Deterministic.
  assert.deepEqual(suggestIssues(CRITERIA), issues);
  // Nothing is invented: ids are the TRD's own.
  assert.ok(issues.every(issue => issue.progress === 'todo' && issue.files.length === 0));
});

test('a grouping is checked against the TRD: missing, duplicate and unknown criteria are refused', () => {
  const base = suggestIssues(CRITERIA);
  assert.ok(validateIssues({ issues: base, current: base[0]!.id }, CRITERIA, NOW).ok);
  const missing = validateIssues({ issues: base.slice(1), current: null }, CRITERIA, NOW);
  assert.equal(missing.ok, false);
  assert.match(!missing.ok ? missing.message : '', /Not grouped/);
  const duplicate = validateIssues({ issues: [...base, { id: 'issue-99', title: 'Dup', criteria: ['AC-01'], files: [], progress: 'todo' }], current: null }, CRITERIA, NOW);
  assert.equal(duplicate.ok, false);
  const unknown = validateIssues({ issues: [{ id: 'issue-1', title: 'All', criteria: [...CRITERIA.map(c => c.id), 'AC-99'], files: [], progress: 'todo' }], current: null }, CRITERIA, NOW);
  assert.equal(unknown.ok, false);
  for (const bad of ['../secret', '/etc/passwd', 'C:/x', 'a\\b', 'a//b']) {
    const result = validateIssues({ issues: [{ id: 'issue-1', title: 'All', criteria: CRITERIA.map(c => c.id), files: [bad], progress: 'todo' }], current: null }, CRITERIA, NOW);
    assert.equal(result.ok, false, bad);
  }
  const current = validateIssues({ issues: base, current: 'issue-nope' }, CRITERIA, NOW);
  assert.equal(current.ok, false);
});

test('resume, next incomplete issue, progress apart from verification, and changed criteria', () => {
  const checked = validateIssues({ issues: [
    { id: 'issue-1', title: 'Notice', criteria: ['AC-01'], files: ['src/notice/NoticeController.java'], progress: 'done' },
    { id: 'issue-2', title: 'FAQ', criteria: ['AC-02', 'AC-06'], progress: 'in-progress' },
    { id: 'issue-3', title: 'Rest', criteria: ['AC-03', 'AC-04', 'AC-05', 'AC-07'] },
  ], current: 'issue-2' }, CRITERIA, NOW);
  assert.ok(checked.ok);
  const issues: WorkIssues = checked.value;
  assert.equal(resumeIssue(issues)!.id, 'issue-2');
  assert.equal(nextIncompleteIssue(issues, 'issue-2')!.id, 'issue-3');
  assert.equal(nextIncompleteIssue(issues, 'issue-3')!.id, 'issue-2', 'wraps, skipping done issues');
  assert.equal(resumeIssue({ ...issues, current: null })!.id, 'issue-2', 'first not done');
  // Done is the person's marker; the issue still shows its unverified criterion.
  const [notice] = issueStatuses(issues, { 'AC-01': 'unverified' });
  assert.equal(notice!.issue.progress, 'done');
  assert.deepEqual(notice!.remaining, ['AC-01']);
  // A new criterion is reported unassigned; a removed one is pruned with its empty issue.
  assert.deepEqual(unassignedCriteria(issues, [...CRITERIA, { id: 'AC-08', text: 'new' }]), ['AC-08']);
  const pruned = pruneIssues(issues, CRITERIA.filter(criterion => criterion.id !== 'AC-01'));
  assert.deepEqual(pruned.issues.map(issue => issue.id), ['issue-2', 'issue-3']);
  assert.equal(storedIssues({ issues: 'bad' } as unknown as WorkIssues), null, 'a malformed stored grouping is ignored');
});

// ---- verification: environment and code changes ----

const PROD = { id: 'AC-07', text: '운영 환경에서 식단 링크가 새 창으로 열린다' };
const LOCAL = { id: 'AC-04', text: '입력창 포커스 시 테두리 색상이 바뀐다' };

test('a criterion that asks for production is not satisfied by a local check', () => {
  assert.equal(requiredEnvironment(PROD), 'production');
  assert.equal(requiredEnvironment(LOCAL), null);
  assert.equal(requiredEnvironment({ text: 'Works on the production server' }), 'production');
  const local = applyResult(undefined, { state: 'passed', evidence: { kind: 'human', environment: 'local', text: 'clicked it locally' } }, PROD, NOW);
  assert.equal(local.ok, false);
  assert.match(!local.ok ? local.error : '', /production verification/);
  const dev = applyResult(undefined, { state: 'passed', evidence: { kind: 'human', environment: 'dev', text: 'dev server' } }, PROD, NOW);
  assert.equal(dev.ok, false);
  const prod = applyResult(undefined, { state: 'passed', evidence: { kind: 'human', environment: 'production', text: 'checked in production after release' } }, PROD, NOW);
  assert.ok(prod.ok);
  // Legacy evidence without an environment does not satisfy production either.
  const legacy: CriterionResult = { state: 'passed', evidence: [{ kind: 'human', text: 'old', at: NOW }], at: NOW, textHash: textHash(PROD.text) };
  assert.equal(effectiveState(legacy, PROD), 'needs-reverify');
  // An AI claim never passes.
  assert.equal(applyResult(undefined, { state: 'passed', evidence: { kind: 'ai', environment: 'production', text: 'AI says done' } }, PROD, NOW).ok, false);
});

test('a local check is stamped by Axio and stops counting when the code changes', () => {
  const stamp = { head: 'abc123', fingerprint: 'fp-1' };
  const saved = applyResult(undefined, { state: 'passed', evidence: { kind: 'tool', environment: 'local', text: './gradlew test passed', fingerprint: 'forged', head: 'forged' } as never }, LOCAL, NOW, undefined, stamp);
  assert.ok(saved.ok);
  const entry = saved.value.evidence[0]!;
  assert.equal(entry.fingerprint, 'fp-1', 'the browser cannot set the fingerprint');
  assert.equal(entry.head, 'abc123');
  assert.equal(effectiveState(saved.value, LOCAL, undefined, 'fp-1'), 'passed');
  assert.equal(effectiveState(saved.value, LOCAL, undefined, 'fp-2'), 'needs-reverify');
  assert.equal(effectiveState(saved.value, LOCAL), 'passed', 'unknown working tree: not judged');
  assert.ok(staleByCode(saved.value, LOCAL, undefined, 'fp-2'));
  assert.equal(readiness([LOCAL], { [LOCAL.id]: saved.value }, 0, {}, 'fp-2').verified, 0);
  assert.equal(readiness([LOCAL], { [LOCAL.id]: saved.value }, 0, {}, 'fp-1').verified, 1);
  // Saving Passed again on changed code is refused until it is checked again.
  const again = applyResult(saved.value, { state: 'passed' }, LOCAL, NOW, undefined, { head: 'abc124', fingerprint: 'fp-2' });
  assert.equal(again.ok, false);
  assert.match(!again.ok ? again.error : '', /code changed/);
  // Production evidence is not tied to the local working tree.
  assert.ok(codeUnchanged({ kind: 'human', text: 'x', at: NOW, environment: 'production', fingerprint: 'fp-1' }, 'fp-9'));
  // A dev-server check carries no stamp.
  const dev = applyResult(undefined, { state: 'passed', evidence: { kind: 'human', environment: 'dev', text: 'dev ok' } }, LOCAL, NOW, undefined, stamp);
  assert.ok(dev.ok);
  assert.equal(dev.value.evidence[0]!.fingerprint, undefined);
});

// ---- Korean review request ----

test('the Korean review request lists Git files and recorded evidence only, and never invents tests', () => {
  const passed = applyResult(undefined, { state: 'passed', evidence: { kind: 'tool', environment: 'local', text: 'FocusTest 3 passed' } }, LOCAL, NOW, undefined, { head: 'h', fingerprint: 'fp-1' });
  assert.ok(passed.ok);
  const input = {
    externalId: 'TRD-000000-010', title: '포털 개선', criteria: [LOCAL, PROD], results: { [LOCAL.id]: passed.value },
    notes: '- 입력창 포커스 스타일 수정', changedPaths: ['src/main/resources/static/css/input.css', 'src/main/java/acme/FocusController.java'], worktree: 'fp-1',
  };
  const text = summaryDraft(input, 'ko', 'review');
  assert.match(text, /src\/main\/resources\/static\/css\/input\.css/);
  assert.match(text, /AC-04: FocusTest 3 passed \(Local\)/);
  assert.match(text, /AC-07 \(미확인\)/);
  assert.match(text, /AC-07: 운영 환경 확인 필요/);
  assert.match(text, /입력창 포커스 스타일 수정/);
  // After a code change the local check is not reported as passing.
  const changed = summaryDraft({ ...input, worktree: 'fp-2' }, 'ko', 'review');
  assert.doesNotMatch(changed, /FocusTest 3 passed/);
  assert.match(changed, /AC-04 \(재확인 필요\)/);
  // Nothing recorded: no test results are claimed.
  const empty = summaryDraft({ ...input, results: {}, notes: '', changedPaths: [] }, 'ko', 'review');
  assert.match(empty, /기록된 확인 결과가 없습니다/);
  assert.match(empty, /변경 내용을 직접 적어 주세요/);
});

// ---- shared git reads ----

function countingClient(): { client: GitClient; calls: string[]; fail: { next: boolean } } {
  const calls: string[] = [];
  const fail = { next: false };
  return {
    calls,
    fail,
    client: {
      root: 'E:/repo',
      run: async operation => {
        calls.push(operation.op);
        if (fail.next) { fail.next = false; throw new Error('spawn failed'); }
        await new Promise(resolve => setTimeout(resolve, 5));
        return { status: 'succeeded', exitCode: 0, stdout: operation.op, stderr: '', outputTruncated: false } as never;
      },
    },
  };
}

test('display git reads share in-flight and recent answers, per folder, for read queries only', async () => {
  clearDisplayGitReads();
  let now = 1000;
  const { client, calls, fail } = countingClient();
  const git = displayGitClient('E:/repo', { base: client, now: () => now });
  await Promise.all([git.run({ op: 'status' }), git.run({ op: 'status' }), git.run({ op: 'head' })]);
  assert.deepEqual(calls.sort(), ['head', 'status']);
  await git.run({ op: 'status' });
  assert.equal(calls.length, 2, 'reused within the TTL');
  now += DISPLAY_TTL_MS + 1;
  await git.run({ op: 'status' });
  assert.equal(calls.length, 3, 'read again after the TTL');
  // Another folder never shares.
  const other = displayGitClient('E:/other', { base: client, now: () => now });
  await other.run({ op: 'status' });
  assert.equal(calls.length, 4);
  // A known change (a command Axio ran ended) forgets that folder's answers only.
  forgetDisplayGitReads('E:/repo');
  await git.run({ op: 'status' });
  assert.equal(calls.length, 5, 'read again after the folder was forgotten, within the TTL');
  await other.run({ op: 'status' });
  assert.equal(calls.length, 5, 'the other folder is still shared');
  calls.length = 4;
  // Not a shared op: always runs.
  await git.run({ op: 'diff', path: 'a.txt' } as never);
  await git.run({ op: 'diff', path: 'a.txt' } as never);
  assert.equal(calls.filter(op => op === 'diff').length, 2);
  // A failed start is not remembered.
  now += DISPLAY_TTL_MS + 1;
  fail.next = true;
  await assert.rejects(git.run({ op: 'git-dir' }));
  await git.run({ op: 'git-dir' });
  assert.equal(calls.filter(op => op === 'git-dir').length, 2);
  clearDisplayGitReads();
});

// ---- one-click resume and next step ----

function record(extra: Partial<WorkRecord['local']> = {}, status = 'RUNNING'): WorkRecord {
  return {
    schemaVersion: 1, key: 'we-adp--trd-000000-010', provider: 'we-adp', scope: 's', externalId: 'TRD-000000-010',
    remote: { externalId: 'TRD-000000-010', title: 'Demo', status, acceptanceCriteria: [LOCAL] } as never,
    review: null, detailed: true, criteriaHashes: {}, criteriaRevisions: {}, criteriaSince: {}, requirementsChangedAt: null,
    firstSeenAt: NOW, lastSyncedAt: NOW, missingSince: null,
    local: { projectId: 'p-1', module: null, taskId: 'task-1', notes: '', results: {}, reviewNotes: {}, summary: null, ...extra },
  } as WorkRecord;
}

const MATCH = { state: 'confirmed', candidates: [] } as never;

test('a row resumes its workspace only when the task exists in the connected project', () => {
  const projects = new Map();
  assert.equal(trdRow(record(), projects, MATCH, new Map([['task-1', 'p-1']])).workspace, 'task-1');
  assert.equal(trdRow(record(), projects, MATCH, new Map([['task-1', 'p-2']])).workspace, null, 'task of another project');
  assert.equal(trdRow(record(), projects, MATCH, new Map()).workspace, null, 'task deleted');
  assert.equal(trdRow(record(), projects, MATCH, new Map([['task-1', 'p-1']])).next?.id, 'resume');
  assert.equal(trdRow(record({ taskId: null }), projects, MATCH, new Map()).next?.id, 'open');
  assert.equal(trdRow(record({}, 'DONE'), projects, MATCH, new Map([['task-1', 'p-1']])).next, null, 'nothing to do on a completed TRD');
});

test('the drawer next step comes from evidence, never from an assistant', () => {
  const entry = (id: string, state: 'not-tested' | 'failed' | 'needs-reverify' | 'passed', verified = false) => ({ criterion: { id, text: `${id} text` }, state, verified });
  assert.match(taskNextStep([entry('AC-01', 'not-tested'), entry('AC-02', 'needs-reverify')], null).label, /Verify again AC-02/);
  assert.match(taskNextStep([entry('AC-01', 'failed'), entry('AC-02', 'not-tested')], null).label, /Fix and verify AC-01/);
  assert.match(taskNextStep([entry('AC-01', 'passed', true)], { id: 'issue-1', title: 'FAQ', criteria: ['AC-01'], files: [], progress: 'in-progress' }).label, /next issue/);
  assert.match(taskNextStep([entry('AC-01', 'passed', true)], null).label, /review summary/);
});

// ---- through the service: issues are saved locally; a local check is stamped from Git ----


test('the service saves a confirmed grouping, keeps criteria untouched, and stamps a local check from Git', async () => {
  const base = await realpath(await mkdtemp(join(tmpdir(), 'axio-workspace-')));
  test.after(() => rm(base, { recursive: true, force: true }));
  const repo = join(base, 'acme-portal');
  execFileSync('git', ['init', '-q', repo]);
  await writeFile(join(repo, 'a.txt'), 'one');
  const home = join(base, 'home');
  const records = new WorkbenchStore(home);
  const work = new WorkService(new WorkStore(home), records);
  test.after(() => work.stop());
  const project = await records.addProject({ name: 'acme-portal', root: repo });
  assert.ok(project.ok);
  assert.ok((await work.setProjectScope(project.value.id, true)).ok);
  const imported = await work.importManual({ externalId: 'TRD-000000-020', title: 'Synthetic', criteria: CRITERIA.map(c => `${c.id}: ${c.text}`).join('\n') });
  assert.ok(imported.ok);
  const key = imported.value.key;
  assert.ok((await work.map(key, { projectId: project.value.id, module: null, remember: false })).ok);

  // Refused: a grouping that leaves a criterion out.
  const partial = await work.updateLocal(key, { issues: { issues: [{ id: 'issue-1', title: 'Some', criteria: ['AC-01'] }], current: null } });
  assert.equal(partial.ok, false);
  const suggestion = suggestIssues(imported.value.remote!.acceptanceCriteria);
  const saved = await work.updateLocal(key, { issues: { issues: suggestion, current: suggestion[0]!.id } });
  assert.ok(saved.ok);
  assert.deepEqual(saved.value.remote!.acceptanceCriteria, imported.value.remote!.acceptanceCriteria, 'criteria are never changed');
  const moved = await work.updateLocal(key, { currentIssue: suggestion[1]!.id, issueProgress: { id: suggestion[0]!.id, progress: 'done' } });
  assert.ok(moved.ok);
  assert.equal(moved.value.local.issues!.current, suggestion[1]!.id);
  assert.equal(moved.value.local.issues!.issues[0]!.progress, 'done');
  assert.equal(Object.keys(moved.value.local.results).length, 0, 'marking an issue done verifies nothing');

  // A local check is stamped with the working tree; editing a file makes it stale.
  const checked = await work.setResult(key, 'AC-04', { state: 'passed', evidence: { kind: 'human', environment: 'local', text: 'checked the focus border' } });
  assert.ok(checked.ok);
  const evidence = checked.value.local.results['AC-04']!.evidence[0]!;
  assert.ok(evidence.fingerprint, 'stamped by the server');
  const { readWorktree } = await import('../lib/server/task-review');
  const before = await readWorktree(project.value, home);
  assert.ok(before.ok);
  assert.equal(effectiveState(checked.value.local.results['AC-04'], LOCAL, undefined, before.snapshot.fingerprint), 'passed');
  await writeFile(join(repo, 'a.txt'), 'two');
  const after = await readWorktree(project.value, home);
  assert.ok(after.ok);
  assert.equal(effectiveState(checked.value.local.results['AC-04'], LOCAL, undefined, after.snapshot.fingerprint), 'needs-reverify');

  // Removing the grouping keeps criteria and results.
  const removed = await work.updateLocal(key, { issues: null });
  assert.ok(removed.ok);
  assert.equal(removed.value.local.issues, null);
  assert.ok(removed.value.local.results['AC-04']);
});
