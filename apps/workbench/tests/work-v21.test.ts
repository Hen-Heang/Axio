import assert from 'node:assert/strict';
import test from 'node:test';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { RequirementText } from '../components/work/requirement-text';
import { actionText, AI_ACTIONS, MORE_ACTIONS } from '../components/work/trd-context';
import { branchSituation } from '../lib/work/branch';
import { CONTEXT_PRESETS, type ContextSection } from '../lib/work/context';
import { junitEvidence, parseJunit } from '../lib/work/junit';
import { summaryDraft, type SummaryInput } from '../lib/work/summary';
import { applyResult, countsAsEvidence, readiness, textHash } from '../lib/work/verification';

/* V2.1 workflow pieces. Synthetic data only (TRD-000000-xxx). */

const NOW = '2026-12-17T00:00:00.000Z';

test('branch: match, another task, base branch, different; the command is only copied and only for a safe name', () => {
  const id = 'TRD-000000-001';
  const expected = 'feature/DR-000000-001-TRD-000000-001/demo';
  assert.equal(branchSituation({ current: expected, expected, externalId: id }).kind, 'match');
  assert.equal(branchSituation({ current: null, expected, externalId: id }).kind, 'unknown');
  const other = branchSituation({ current: 'feature/FRD-000000-009/TRD-000000-002/demo', expected, externalId: id });
  assert.equal(other.kind, 'other-task');
  assert.deepEqual(other.otherTasks, ['TRD-000000-002']);
  assert.match(other.message!, /may belong to another task \(TRD-000000-002\)/);
  assert.equal(other.command, `git switch ${expected}`);
  assert.equal(branchSituation({ current: 'develop', expected, externalId: id }).kind, 'base');
  assert.equal(branchSituation({ current: 'feature/x', expected, externalId: id }).kind, 'different');
  // A branch name that could inject a shell command is never offered as a command.
  assert.equal(branchSituation({ current: 'develop', expected: 'x; rm -rf /', externalId: id }).command, null);
  assert.equal(branchSituation({ current: 'develop', expected: 'a/../b', externalId: id }).command, null);
  // No expected branch, the branch names this TRD: fine.
  assert.equal(branchSituation({ current: `feature/${id}/demo`, expected: null, externalId: id }).kind, 'match');
});

test('JUnit XML: cases, failures, skipped and entities are read as text', () => {
  const xml = `<?xml version="1.0"?>
<testsuite name="DemoTest" tests="4">
  <testcase classname="com.example.demo.DemoTest" name="savesOrder" time="0.1"/>
  <testcase classname="com.example.demo.DemoTest" name="rejects&amp;logs"><failure message="expected &lt;200&gt;&#10;but was 500" type="AssertionError">stack</failure></testcase>
  <testcase classname="com.example.demo.DemoTest" name="later"><skipped/></testcase>
  <testcase classname="com.example.demo.DemoTest" name="errors"><error message="NPE"/></testcase>
</testsuite>`;
  const report = parseJunit('TEST-DemoTest.xml', xml);
  assert.deepEqual([report.passed, report.failed, report.skipped], [1, 2, 1]);
  assert.equal(report.cases[0]!.name, 'DemoTest.savesOrder');
  assert.equal(report.cases[1]!.name, 'DemoTest.rejects&logs');
  assert.equal(report.cases[1]!.message, 'expected <200>');
  assert.match(junitEvidence(report, report.cases[0]!), /^JUnit DemoTest\.savesOrder passed — TEST-DemoTest\.xml: 1 passed, 2 failed, 1 skipped$/);
  assert.equal(parseJunit('empty.xml', '<html><script>x</script></html>').cases.length, 0);
});

test('evidence categories: a build never passes a criterion; one JUnit test may support several criteria', () => {
  const text = { id: 'AC-01', text: 'Given A, expected B' };
  const build = applyResult(undefined, { state: 'passed', evidence: { kind: 'tool', category: 'gradle-build', text: './gradlew build OK' } }, text, NOW);
  assert.equal(build.ok, false);
  assert.match(build.ok ? '' : build.error, /compiles, not that this criterion is met/);
  assert.equal(countsAsEvidence({ kind: 'tool', category: 'maven-build', text: 'mvn verify', at: NOW }), false);
  assert.equal(applyResult(undefined, { state: 'passed', evidence: { kind: 'tool', category: 'bogus', text: 'x' } }, text, NOW).ok, false);

  const junit = { kind: 'tool', category: 'junit', text: 'JUnit DemoTest.savesOrder passed' };
  const one = applyResult(undefined, { state: 'passed', evidence: junit }, { id: 'AC-01', text: 'AC-01' }, NOW);
  const two = applyResult(undefined, { state: 'passed', evidence: junit }, { id: 'AC-02', text: 'AC-02' }, NOW);
  assert.ok(one.ok && two.ok);
  const criteria = [{ id: 'AC-01', text: 'AC-01' }, { id: 'AC-02', text: 'AC-02' }];
  const status = readiness(criteria, { 'AC-01': one.value, 'AC-02': two.value });
  assert.equal(status.verified, 2);
  assert.equal(status.ready, true);
});

const SUMMARY: SummaryInput = {
  externalId: 'TRD-000000-001',
  title: 'Demo export check',
  criteria: [{ id: 'AC-01', text: 'one' }, { id: 'AC-02', text: 'two' }, { id: 'AC-03', text: 'three' }],
  results: {
    'AC-01': { state: 'passed', evidence: [{ kind: 'tool', category: 'junit', text: 'JUnit DemoTest.one passed', at: NOW }], at: NOW, textHash: textHash('one') },
    'AC-02': { state: 'blocked', evidence: [], note: 'dev DB unreachable', at: NOW, textHash: textHash('two') },
  },
  notes: '엑셀 다운로드 2차 인증 검증 로직을 수정했습니다.\n추가 메모',
  changedFiles: 4,
  module: 'demo-api',
};

test('summary formats: quick update is short; review request asks for review; nothing is invented', () => {
  const quick = summaryDraft(SUMMARY, 'ko', 'quick');
  const lines = quick.split('\n').filter(line => line.trim());
  assert.ok(lines.length <= 5, quick);
  assert.match(quick, /^\[TRD-000000-001\] 진행 상황 공유드립니다\./);
  assert.match(quick, /엑셀 다운로드 2차 인증 검증 로직을 수정했습니다\./);
  assert.match(quick, /완료 조건 3건 중 1건 확인했습니다\./);
  assert.match(quick, /1건은 진행하지 못했습니다 \(dev DB unreachable\)/);
  assert.doesNotMatch(quick, /추가 메모/);

  // The Korean review request: TRD ID, 변경 내용, 수정 파일, 테스트 결과, 미검증 항목, 확인 필요 사항, 리뷰 요청.
  const review = summaryDraft(SUMMARY, 'ko', 'review');
  const headings = [...review.matchAll(/^■ (.+)$/gm)].map(match => match[1]);
  assert.deepEqual(headings, ['TRD ID', '변경 내용', '수정 파일', '테스트 결과', '미검증 항목', '확인 필요 사항', '리뷰 요청']);
  assert.match(review, /TRD-000000-001 \(모듈 demo-api\)/);
  assert.match(review, /변경 파일 4건 \(Git 기준\)/);
  assert.match(review, /AC-01: JUnit DemoTest\.one passed/);
  assert.match(review, /AC-02 \(진행 불가: dev DB unreachable\) two/);
  assert.match(review, /AC-03 \(미확인\) three/);
  assert.match(review, /완료 조건 3건 중 1건 확인/);
  assert.match(review, /검토 부탁드립니다\.$/);

  const english = summaryDraft({ ...SUMMARY, notes: '', results: {} }, 'en', 'quick');
  assert.match(english, /Describe the work yourself\./);
  assert.match(english, /No verification results recorded yet\./);
  assert.doesNotMatch(english, /verified\b.*of/);
  // The detailed report keeps every criterion.
  assert.match(summaryDraft(SUMMARY, 'ko', 'detailed'), /AC-03 미확인: three/);
});

test('requirement text renders as text only: no HTML, links, images or scripts from WE-ADP', () => {
  const hostile = '## Scope\n- item <script>alert(1)</script>\n- ![x](http://evil.example/a.png) [link](javascript:alert(1))\n<img src=x onerror=alert(1)>\n\n```\ncode()\n```';
  const html = renderToStaticMarkup(createElement(RequirementText, { text: hostile }));
  // Every real tag the renderer produced: none is a script, image or link, none has an event handler or URL.
  const tags = html.match(/<[a-z][^>]*>/gi) ?? [];
  for (const tag of tags) {
    assert.doesNotMatch(tag, /^<(script|img|a|iframe|object|embed|link|style)\b/i, tag);
    assert.doesNotMatch(tag, /\s(on\w+|href|src)=/i, tag);
  }
  assert.match(html, /&lt;script&gt;/);
  assert.match(html, /<details[^>]*open/);
  assert.match(html, /<li[^>]*>item/);
  assert.match(html, /<pre[^>]*>code\(\)<\/pre>/);
});

test('AI actions: five main actions, each prompt carries its own preset, none claims to run anything', () => {
  assert.deepEqual(AI_ACTIONS.map(action => action.label), ['Understand', 'Plan', 'Implement', 'Verify', 'Summarize']);
  assert.ok(MORE_ACTIONS.some(action => action.label === 'Analyze review failure'));
  const sections: ContextSection[] = [
    { id: 'identity', label: 'TRD', text: '# TRD-000000-001' },
    { id: 'requirements', label: 'Requirements', text: '## Requirement\nDo X' },
    { id: 'review', label: 'Review', text: '## Review\nAC-01 failed' },
  ];
  const understand = actionText(AI_ACTIONS[0], sections);
  assert.match(understand, /Do not edit files/);
  assert.match(understand, /Do X/);
  assert.doesNotMatch(understand, /AC-01 failed/, 'standard preset leaves the review out');
  assert.match(actionText(AI_ACTIONS[3], sections), /AC-01 failed/, 'verify uses the review preset');
  assert.ok(CONTEXT_PRESETS.standard.sections.includes('requirements'));
});
