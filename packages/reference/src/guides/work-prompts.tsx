import Link from 'next/link';
import { DocsPage, docsLink, ExternalLink } from '../components/docs/docs-page';
import { PromptBlock } from '../components/docs/prompt-block';
import type { GuideProps } from '../lib/guides';

export const meta = {
  title: 'Prompt library for work',
  description: 'Copyable prompts for everyday engineering work with an assistant: bounded tasks, deep dives, learning, diagnosis, review, recovery and handoff, plus a rubric for judging the answers.',
};

const outline = [
  ['use', 'How to use these'],
  ['task', 'Bounded task'],
  ['deep-dive', 'Feature deep dive'],
  ['learn', 'Learn, not copy'],
  ['diagnose', 'Diagnose'],
  ['review', 'Independent review'],
  ['recover', 'Recover a session'],
  ['handoff', 'Handoff'],
  ['research', 'Research a choice'],
  ['phases', 'An assigned task, phase by phase'],
  ['evaluate', 'Evaluate an answer'],
] as const;

const taskPrompt = `Goal: [one observable outcome].
Scope: [files or modules allowed]. Out of scope: [what must not change].
Constraints: keep the public API and data contracts; no new dependencies; no migrations.
Acceptance: [checks that prove it, e.g. a named test passes, an endpoint returns X].

Investigate first and give me a plan of at most five steps. Wait for my approval before editing.
After the change, list the files changed, the commands you ran with their results, and what you did not verify.`;

const deepDivePrompt = `Explain how [feature] works in this repository. Read-only.
Cover: the entry point, the call chain to the database, the transaction boundary,
the authorization checks, the error paths, and the tests that cover it.
Cite file and method for each step. Label each claim VERIFIED, INFERRED or NOT FOUND.`;

const learnPrompt = `I am learning [concept]. Do not give me the finished solution.
1. Ask me two questions to find what I already understand.
2. Give a hint for the next step only.
3. When I answer, tell me what is right, what is wrong and why.
4. End with one small exercise I can verify myself, and how to verify it.`;

const diagnosePrompt = `Observed: [actual result and sanitized error]. Expected: [expected result].
Reproduction: [steps]. My hypothesis: [what I think and why].

Read-only. Tell me whether the evidence supports my hypothesis, what else could explain it,
and the smallest step that would tell the candidates apart. Do not propose a fix yet.`;

const reviewPrompt = `Review this diff as a senior engineer who did not write it. Read-only.
Order findings by severity: correctness, authorization and security, data integrity, then tests.
For each: file and line, the concrete failure scenario, and the smallest fix.
Say "no findings" for a category rather than inventing one. Diff: [diff or branch].`;

const recoverPrompt = `Stop editing. Summarize this session:
the goal, what changed (files), what was verified and how, what failed and why,
and the assumptions we made. Then propose the single next step.
If we have tried two fixes that did not work, say what we still do not know.`;

const handoffPrompt = `Write a handoff for someone continuing this work tomorrow.
Goal; status; files changed; decisions and why; commands run and results;
open questions and blockers; failed attempts; the exact next step.
Keep it under 30 lines. Do not claim a check passed unless it was run.`;

const researchPrompt = `I need to choose between [A] and [B] for [purpose] in this project.
Compare them on: fit with the existing code, operational cost, failure modes, and how to test each.
Cite official documentation for any version-specific claim and say when you are unsure.
Recommend one, and say what evidence would change the recommendation.`;

const challengePrompt = `Here is my plan: [plan]. Argue against it.
Find the two strongest objections, the case it handles worst, and what I have not checked.
Do not rewrite the plan; I will decide.`;

const PHASES = [
  ['1 · Understand', 'Restate the task, the affected screens and data, and the open questions.', 'You confirm the scope with the requester.'],
  ['2 · Investigate', 'Read-only map of the code path and every module that shares it.', 'You check the citations.'],
  ['3 · Plan', 'Small steps, each with its check; risks and rollback.', 'You approve or cut it.'],
  ['4 · Implement', 'One step at a time inside the approved scope.', 'You read every diff.'],
  ['5 · Verify', 'The named checks, with commands and results.', 'You run or watch them.'],
  ['6 · Hand off', 'Summary, evidence, open items.', 'You write the PR description in your words.'],
] as const;

const phasePrompt = `We are in phase [n: name] of this task: [task].
Do only what this phase needs, then stop and show me the result.
Do not start the next phase until I say so.`;

const RUBRIC = [
  ['Rule', 'Does the answer state the business or technical rule correctly?'],
  ['Citation', 'Do the files, methods and lines it cites exist and say what it claims?'],
  ['Test', 'Does it point to a real test, or propose one, that would prove the claim?'],
  ['Gaps', 'Does it say what it could not verify, instead of filling the gap with a guess?'],
] as const;

const cell = 'px-4 py-2.5 align-top';

/** The "work-prompts" guide. Every link is built from the app's GuideLinks. */
export function WorkPromptsGuide({ links, nav }: GuideProps) {
  return (
    <DocsPage
      nav={nav}
      current={links.guide('work-prompts')}
      title="Prompt library for work"
      summary="Prompts that keep an assistant bounded, honest about evidence and in service of your judgment. Copy one, fill the brackets, and keep the parts that ask for citations and limits."
      sections={outline}
    >
      <section id="use">
        <h2>How to use these</h2>
        <ul>
          <li>Replace every <code>[bracket]</code>. A vague goal gets a vague answer.</li>
          <li>Keep the read-only, citation and “what you did not verify” lines. They are what make an answer checkable.</li>
          <li>Never paste credentials, customer data or internal identifiers. Describe the shape of the data instead.</li>
          <li>One prompt, one job. Start a fresh session when the task changes.</li>
        </ul>
        <p>For a longer brief with acceptance checks, see <Link className={docsLink} href={links.guide('task-brief')}>Write a task brief</Link>.</p>
      </section>

      <section id="task">
        <h2>Bounded task</h2>
        <p>For a change you could describe in one sentence. The assistant plans first and waits.</p>
        <PromptBlock label="Bounded task" value={taskPrompt} />
      </section>

      <section id="deep-dive">
        <h2>Feature deep dive</h2>
        <p>Before you change a feature you have not worked on. Compare the answer with your own trace.</p>
        <PromptBlock label="Feature deep dive, read-only" value={deepDivePrompt} />
      </section>

      <section id="learn">
        <h2>Learn, not copy</h2>
        <p>When the goal is that you understand something, not that it gets done.</p>
        <PromptBlock label="Learning mode" value={learnPrompt} />
      </section>

      <section id="diagnose">
        <h2>Diagnose</h2>
        <p>Bring your own hypothesis. See <Link className={docsLink} href={links.guide('debugging')}>Debug systematically</Link> for the method around it.</p>
        <PromptBlock label="Test my hypothesis" value={diagnosePrompt} />
      </section>

      <section id="review">
        <h2>Independent review</h2>
        <p>Run it in a fresh session, so the reviewer is not anchored on the reasoning that produced the change.</p>
        <PromptBlock label="Independent review" value={reviewPrompt} />
      </section>

      <section id="recover">
        <h2>Recover a session</h2>
        <p>When fixes start to pile up without progress.</p>
        <PromptBlock label="Recover a session" value={recoverPrompt} />
      </section>

      <section id="handoff">
        <h2>Handoff</h2>
        <PromptBlock label="Handoff" value={handoffPrompt} />
      </section>

      <section id="research">
        <h2>Research a choice</h2>
        <PromptBlock label="Compare two options" value={researchPrompt} />
        <p>And when you already have a plan, ask for the case against it:</p>
        <PromptBlock label="Challenge my plan" value={challengePrompt} />
      </section>

      <section id="phases">
        <h2>An assigned task, phase by phase</h2>
        <p>For a ticket that touches more than one file, run it in phases and stop between them. You own each gate.</p>
        <div tabIndex={0} role="region" aria-label="Task phases" className="overflow-x-auto rounded-lg border outline-none focus-visible:ring-2 focus-visible:ring-ring">
          <table className="w-full text-left text-sm">
            <thead className="bg-muted text-xs text-muted-foreground"><tr><th scope="col" className={cell}>Phase</th><th scope="col" className={cell}>Assistant produces</th><th scope="col" className={cell}>Your gate</th></tr></thead>
            <tbody className="divide-y">{PHASES.map(([phase, output, gate]) => (<tr key={phase}><th scope="row" className={cell + ' whitespace-nowrap font-medium'}>{phase}</th><td className={cell}>{output}</td><td className={cell}>{gate}</td></tr>))}</tbody>
          </table>
        </div>
        <PromptBlock label="Run one phase" value={phasePrompt} />
      </section>

      <section id="evaluate">
        <h2>Evaluate an answer</h2>
        <p>Score an answer on four points before you act on it:</p>
        <dl className="grid gap-3">{RUBRIC.map(([term, text]) => (<div key={term}><dt>{term}</dt><dd>{text}</dd></div>))}</dl>
        <p>To compare two prompts or two assistants fairly, keep everything else equal: the same revision of the code, the same model and the same permissions. Change one thing, run both, and score both with the same four points.</p>
        <p>When a template keeps missing something, add one line that asks for it, and keep the version that scores better. The Engineering Lab <ExternalLink href="https://henheang.site/ai-engineering/prompts">Prompt Library</ExternalLink> has more prompts with their expected output.</p>
      </section>
    </DocsPage>
  );
}
