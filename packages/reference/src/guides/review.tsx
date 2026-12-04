import Link from 'next/link';
import { CommandBlock } from '../components/docs/command-block';
import { DocsPage, ExternalLink, docsLink } from '../components/docs/docs-page';
import type { GuideProps } from '../lib/guides';
import { PromptBlock } from '../components/docs/prompt-block';

const outline = [
  ['checklist', 'Completion checklist'],
  ['diff', 'Read the diff yourself'],
  ['evidence', 'Read the recorded evidence'],
  ['second-pass', 'Ask for an independent review'],
  ['describe', 'Describe the change'],
  ['drift', 'Stop a drifting session'],
  ['handoff', 'Hand off and resume'],
] as const;

export const meta = {
  title: 'Review an AI change',
  description: 'Check an AI-assisted change against the request, read the diff and the recorded evidence, and hand off honestly.'
};

const CHECKLIST = [
  'The result matches the original request, not a reinterpretation of it.',
  'Only the smallest useful area changed. Unrelated files are untouched.',
  'The checks fit the change: the success case, the edge case and the regression you named.',
  'The report separates passed, failed and not-run checks.',
  'You have read the diff and any new files yourself.',
  'Nothing was committed, pushed, deployed or written to shared data without your say-so.',
] as const;

const reviewPrompt = `Review [the current working diff / these files] against [the request and acceptance checks]. Do not edit.
Prioritize concrete defects, regressions, security issues and missing tests.
For each finding give the severity, file and line, a failure scenario, and the evidence.
Do not invent issues to fill a quota. Separate questions from confirmed defects.
State what you inspected, what you ran, and what remains unverified.`;

const driftPrompt = `Pause new changes. Restate the original goal and the current acceptance checks.
List the files changed, the checks actually run, the failed attempts and the open questions.
Identify where the work drifted from the request.
Propose one narrow next step. Do not revert unrelated work.`;

const handoffPrompt = `Write a short handoff:
goal; branch; changed files; decisions and the reason for each;
checks with their exact outcomes; failed attempts; blockers; next action.
Mark assumptions and facts that may be stale. Leave out secrets.
Do not claim a commit, push, deployment or test that you did not verify.`;

/** The "review" guide. Every link is built from the app's GuideLinks. */
export function ReviewGuide({ links, nav }: GuideProps) {
  return (
    <DocsPage
      nav={nav} current={links.guide('review')}
      title="Review an AI change"
      summary="You own the change the assistant made. Before you stage it, check it against the request, read the diff, and know which claims have evidence behind them."
      sections={outline}
    >
      <section id="checklist">
        <h2>Completion checklist</h2>
        <p>Run through this before staging. If you cannot tick an item, that is the next thing to do, not something to note for later.</p>
        <ul>{CHECKLIST.map(item => <li key={item}>{item}</li>)}</ul>
      </section>

      <section id="diff">
        <h2>Read the diff yourself</h2>
        <p>Run these in the project repository. Ordinary <code>git diff</code> leaves out untracked files, so open any new file directly, such as a new test.</p>
        <CommandBlock label="Inspect unstaged changes" commands={`git status --short
git diff --stat
git diff --check
git diff`} />
        <p><code>--stat</code> shows which files moved and by how much: a surprise there is worth a question before you read further. <code>--check</code> reports whitespace errors and leftover conflict markers.</p>
        <p>Stage only the task files by name, then read what you are about to commit:</p>
        <CommandBlock label="Stage named files and inspect the staged diff" commands={`git add -- path/to/changed-file path/to/new-test
git diff --cached --check
git diff --cached`} />
      </section>

      <section id="evidence">
        <h2>Read the recorded evidence</h2>
        <p>In a project that uses AX Harness, <code>ax quality</code> previews the declared gates and <code>ax quality --execute</code> runs the executable ones. Open the path printed after <code>Recorded:</code> to see what actually ran.</p>
        <ul>
          <li><code>PASSED</code> or <code>FAILED</code> is a gate that ran.</li>
          <li><code>UNRUN</code> is a gate that did not, such as a human review gate. It is not a pass.</li>
          <li>A final <code>INCOMPLETE</code> means something stayed unrun, so the command exits with 1 even when every test passed. Finish the manual gates yourself.</li>
        </ul>
        <p>A run on a working tree with uncommitted changes covers that tree, not the commit it started from. The <Link className={docsLink} href={links.reference('/quality')}>quality gates reference</Link> lists every gate and what each profile maps it to.</p>
      </section>

      <section id="second-pass">
        <h2>Ask for an independent review</h2>
        <p>A second pass catches what the author missed, including when the author is an assistant. Ask in a fresh session so it does not inherit the first one’s assumptions, and inspect each finding before acting on it: a confident finding can still be wrong.</p>
        <PromptBlock label="Independent review prompt" value={reviewPrompt} />
      </section>

      <section id="describe">
        <h2>Describe the change</h2>
        <p>Whether you write a commit message or a pull request, a reviewer needs the same four things. If you cannot write them without asking the assistant, you are not ready to commit.</p>
        <ul>
          <li><strong>What</strong> changed, in behavior rather than files.</li>
          <li><strong>Why</strong> it changed: the request and its acceptance checks.</li>
          <li><strong>How</strong> it was done, including the decisions you made and the alternatives you rejected.</li>
          <li><strong>Evidence</strong>: the checks that ran with their results, and what remains unverified.</li>
        </ul>
        <p>Keep the scope to one task. A change that also tidies unrelated code is harder to review and harder to revert.</p>
      </section>

      <section id="drift">
        <h2>Stop a drifting session</h2>
        <p>After two fixes that did not work, stop asking for a third. Ask for the evidence observed so far, the hypotheses already ruled out, and the smallest next diagnostic step. Repeating “try again” rarely helps; changing one missing piece of context usually does.</p>
        <PromptBlock label="Recover a drifting session" value={driftPrompt} />
        <p>The two-attempt limit is a habit to adopt, not a setting. The AX Harness lifecycle contract expresses the same idea: failure paths are bounded by <code>limits.max_retries</code> in <code>.ax/project.yaml</code>, and an exhausted budget stops and returns to a person. It is a declared contract, not a limit your assistant enforces on its own; see the <Link className={docsLink} href={links.reference('/workflow')}>lifecycle reference</Link>.</p>
      </section>

      <section id="handoff">
        <h2>Hand off and resume</h2>
        <p>Before switching tasks or starting a fresh session, ask for a handoff. Start the next session with it and the relevant files, and re-check any fact that may have changed in between.</p>
        <PromptBlock label="Handoff prompt" value={handoffPrompt} />
        <p>The <ExternalLink href="https://henheang.site/lab/handbook">Engineering Lab Agent Coding Handbook</ExternalLink> covers daily review habits with Claude Code and Codex in more depth.</p>
      </section>
    </DocsPage>
  );
}
