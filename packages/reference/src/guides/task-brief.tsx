import Link from 'next/link';
import { DocsPage, ExternalLink, docsLink } from '../components/docs/docs-page';
import type { GuideProps } from '../lib/guides';
import { PromptBlock } from '../components/docs/prompt-block';

const outline = [
  ['fields', 'Six fields'],
  ['examples', 'Weak and better requests'],
  ['kind', 'Match the kind of work'],
  ['checks', 'Ask for a check'],
  ['context', 'Put context in the right place'],
  ['template', 'Copyable template'],
] as const;

export const meta = {
  title: 'Write a task brief',
  description: 'Turn a vague request into a bounded task an AI assistant can investigate, change and verify.'
};

const FIELDS = [
  ['Goal', 'One observable outcome. “Callers can filter transactions by status”, not “improve the transaction API”.'],
  ['Context', 'The project, the files you already know matter, and a sanitized error or example request.'],
  ['Scope', 'Where the change may happen. Everything else is preserved.'],
  ['Constraints', 'Behavior, API shape or data that must not change.'],
  ['Acceptance checks', 'A success case, a failure or edge case, and the regression you are worried about.'],
  ['Output', 'What you want back: changed files, an explanation, the checks run with their outcomes, and remaining risks.'],
] as const;

const EXAMPLES = [
  ['“Fix my API.”', '“Investigate why GET /transactions returns 500 when status is empty. Here is the sanitized request and stack trace. Explain the cause before editing.”'],
  ['“Add a filter.”', '“Add an optional status filter to the transaction list. Omitting it must return the same rows in the same order. Change only the controller, service and mapper involved.”'],
  ['“Explain Spring.”', '“Explain this controller-to-SQL flow through one example request, then ask me three questions to check my understanding.”'],
] as const;

const KINDS = [
  ['Understand a feature', 'Read-only investigation', 'File references and one concrete input and output'],
  ['Repair a bug', 'Reproduce, narrow the cause, then patch', 'A regression test and the limits that remain'],
  ['Change a screen', 'Audit, agree the layout, then implement', 'Screenshots and interaction checks at named widths'],
  ['Research a changing topic', 'Search current primary sources', 'Links, the date read, and open disagreements'],
] as const;

const PLACES = [
  ['This task’s desired behavior', 'The prompt itself'],
  ['Durable project rules', <><code>AGENTS.md</code>, or a short <code>CLAUDE.md</code> that points to it</>],
  ['Facts about one area of the project', <>A document under <code>.ax/context/</code>, such as <code>architecture.md</code> or <code>database.md</code></>],
  ['A procedure you repeat', <>A skill, such as the <code>/ax-task</code> skill that <code>ax init --write</code> generates</>],
  ['Findings to carry into the next session', 'A handoff note, outside the commit unless it belongs there'],
] as const;

const template = `Goal: [one observable outcome]
Context: [project, relevant files, sanitized error or example]
Scope: [the area that may change]. Preserve unrelated work.
Constraints: [behavior, API shape or data that must not change]
Acceptance checks: [success case], [failure or edge case], [regression]
Output: changed files, explanation, the exact checks run and their outcomes, remaining risks.

Read the project instructions first. Investigate before editing.
For a substantial or unclear change, show a short plan and wait for my approval.
For a small, clear change, make the smallest patch and verify it.
Do not read secrets, change shared data, commit, push or deploy.
If a check cannot run, say why. Do not report it as passed.`;

const cell = 'px-4 py-2.5 align-top';
const head = 'bg-muted text-xs text-muted-foreground';

/** The "task-brief" guide. Every link is built from the app's GuideLinks. */
export function TaskBriefGuide({ links, nav }: GuideProps) {
  return (
    <DocsPage
      nav={nav} current={links.guide('task-brief')}
      title="Write a task brief"
      summary="A clear brief does most of the work. Say what done looks like, give the evidence that matters, keep the task bounded, and ask for a result you can check."
      sections={outline}
    >
      <section id="fields">
        <h2>Six fields</h2>
        <p>Before sending a request, ask yourself: could another developer understand the result I want without knowing what is in my head? Six short fields usually get you there. Add one example when the expected format is hard to describe.</p>
        <dl className="grid gap-3">
          {FIELDS.map(([term, text]) => (<div key={term}><dt>{term}</dt><dd>{text}</dd></div>))}
        </dl>
      </section>

      <section id="examples">
        <h2>Weak and better requests</h2>
        <div tabIndex={0} role="region" aria-label="Weak and better requests" className="overflow-x-auto rounded-lg border outline-none focus-visible:ring-2 focus-visible:ring-ring">
          <table className="w-full text-left text-sm">
            <thead className={head}><tr><th scope="col" className={cell}>Weak</th><th scope="col" className={cell}>Better</th></tr></thead>
            <tbody className="divide-y">{EXAMPLES.map(([weak, better]) => (<tr key={weak}><td className={cell + ' whitespace-nowrap'}>{weak}</td><td className={cell}>{better}</td></tr>))}</tbody>
          </table>
        </div>
        <p>The better versions name an observable result and say what must stay the same. That is what makes the answer checkable.</p>
      </section>

      <section id="kind">
        <h2>Match the kind of work</h2>
        <p>Different tasks need different evidence. Ask for it up front instead of after the change.</p>
        <div tabIndex={0} role="region" aria-label="Kinds of work and the evidence to request" className="overflow-x-auto rounded-lg border outline-none focus-visible:ring-2 focus-visible:ring-ring">
          <table className="w-full text-left text-sm">
            <thead className={head}><tr><th scope="col" className={cell}>Need</th><th scope="col" className={cell}>Approach</th><th scope="col" className={cell}>Evidence to request</th></tr></thead>
            <tbody className="divide-y">{KINDS.map(([need, approach, evidence]) => (<tr key={need}><th scope="row" className={cell + ' font-medium'}>{need}</th><td className={cell}>{approach}</td><td className={cell}>{evidence}</td></tr>))}</tbody>
          </table>
        </div>
        <p>Do not demand a formal plan for a one-line correction. Use an explicit approval step when the task is unclear, destructive, expensive or crosses a system boundary.</p>
      </section>

      <section id="checks">
        <h2>Ask for a check, not a summary</h2>
        <p>A confident summary is not evidence. A check is a test, a build result, a fixture comparison or a screenshot you can open yourself. In a project that uses AX Harness, <code>ax quality --execute</code> runs the declared gates and records what ran; see <Link className={docsLink} href={links.guide('commands')}>CLI commands</Link>.</p>
        <p>Ask the assistant to separate passed, failed and not-run checks. A check that did not run is not a pass, and the report should say so.</p>
      </section>

      <section id="context">
        <h2>Put context in the right place</h2>
        <p>Repeating the same background in every prompt is a sign it belongs in a file. Keep each kind of information where the next session can find it.</p>
        <div tabIndex={0} role="region" aria-label="Where each kind of information belongs" className="overflow-x-auto rounded-lg border outline-none focus-visible:ring-2 focus-visible:ring-ring">
          <table className="w-full text-left text-sm">
            <thead className={head}><tr><th scope="col" className={cell}>Information</th><th scope="col" className={cell}>Where it belongs</th></tr></thead>
            <tbody className="divide-y">{PLACES.map(([what, where]) => (<tr key={what}><th scope="row" className={cell + ' font-medium'}>{what}</th><td className={cell}>{where}</td></tr>))}</tbody>
          </table>
        </div>
        <p>Start with one concise instruction file. Add a skill only after a procedure has proved useful several times. Never put credentials in instructions, context documents or handoffs.</p>
      </section>

      <section id="template">
        <h2>Copyable template</h2>
        <p>Replace the bracketed fields. It works in any assistant; in Claude Code you can pass the same text to the project’s <code>/ax-task</code> skill.</p>
        <PromptBlock label="Bounded task brief" value={template} />
        <p>To try it on a real change, follow the <Link className={docsLink} href={links.guide('daily-git')}>daily Git workflow</Link>. For more prompts with their expected output, browse the <ExternalLink href="https://henheang.site/ai-engineering/prompts">Engineering Lab Prompt Library</ExternalLink>.</p>
      </section>
    </DocsPage>
  );
}
