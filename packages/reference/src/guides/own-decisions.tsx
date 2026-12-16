import Link from 'next/link';
import { DocsPage, ExternalLink, docsLink } from '../components/docs/docs-page';
import type { GuideProps } from '../lib/guides';
import { PromptBlock } from '../components/docs/prompt-block';

const outline = [
  ['ownership', 'Who owns what'],
  ['think-first', 'Think before you ask'],
  ['debug', 'Debug from a hypothesis'],
  ['acceptance', 'Acceptance gate'],
  ['modes', 'Learning and delivery'],
  ['warning-signs', 'Warning signs'],
] as const;

export const meta = {
  title: 'Keep the decisions',
  description: 'Use AI to go faster without handing over requirements, business rules, data and security decisions, and the final call.'
};

const OWNERSHIP = [
  ['Requirements and business rules', 'You', 'Challenge the rules and find missing edge cases'],
  ['Architecture and API behavior', 'You', 'Compare alternatives and name the risks'],
  ['SQL and the data model', 'You first', 'Review correctness and performance'],
  ['Security, authorization and transactions', 'You', 'Point out what a change weakens'],
  ['Debugging', 'You first', 'Challenge your hypothesis'],
  ['Boilerplate, mapping code and DTOs', 'AI', 'Generate; you verify'],
  ['Tests', 'Shared', 'Suggest cases; you judge the coverage'],
  ['Documentation', 'AI', 'Draft from the real implementation'],
  ['The final decision', 'You', 'Supply evidence and trade-offs'],
] as const;

const BEFORE = [
  'Explain the problem in your own words.',
  'Name the business action, who may perform it, and what changes after it succeeds.',
  'List what must not happen, and what happens on failure.',
  'Ask whether it can happen twice, or at the same time from two users.',
  'Write down at least one possible solution or hypothesis, and what you are unsure about.',
] as const;

const GATE = [
  'You understand every important section and can explain why it works.',
  'The business rules, authorization, error cases and transaction behavior are checked.',
  'The relevant tests ran, and you read their results.',
  'Unnecessary complexity is gone, and the code follows the project’s existing conventions.',
  'You could debug it later without regenerating the feature.',
] as const;

const SIGNS = [
  'You ask “what next?” at every step.',
  'You paste every error before reading it.',
  'You approve an architecture without comparing alternatives.',
  'You cannot explain yesterday’s generated code.',
  'You keep regenerating code instead of debugging it.',
  'Your prompts contain the assistant’s reasoning rather than your own.',
] as const;

const debugPrompt = `I think the failure is caused by [cause] because [evidence].
Here is the full error and the relevant code.
Do not give me a full replacement yet.
Check my hypothesis: what supports it, what rejects it,
and what I should inspect next.`;

const challengePrompt = `My current choice is [X], because [A], [B] and [C].
An alternative, [Y], may be better for [Z].
Challenge my reasoning and point out risks I missed.
Do not choose for me until you have evaluated my assumptions.`;

const cell = 'px-4 py-2.5 align-top';

/** The "own-decisions" guide. Every link is built from the app's GuideLinks. */
export function OwnDecisionsGuide({ links, nav }: GuideProps) {
  return (
    <DocsPage
      nav={nav} current={links.guide('own-decisions')}
      title="Keep the decisions"
      summary="An assistant can write much of the code. It should not own the requirement, the business rules, the data or the final call. Use it to challenge and accelerate your thinking, not to replace it."
      sections={outline}
    >
      <section id="ownership">
        <h2>Who owns what</h2>
        <p>You do not need to type every line. You do need to own every important decision. Backend work is where this matters most, because business rules, data integrity and security live there.</p>
        <div tabIndex={0} role="region" aria-label="Who owns each kind of work" className="overflow-x-auto rounded-lg border outline-none focus-visible:ring-2 focus-visible:ring-ring">
          <table className="w-full text-left text-sm">
            <thead className="bg-muted text-xs text-muted-foreground"><tr><th scope="col" className={cell}>Work</th><th scope="col" className={cell}>Default owner</th><th scope="col" className={cell}>How AI helps</th></tr></thead>
            <tbody className="divide-y">{OWNERSHIP.map(([work, owner, help]) => (<tr key={work}><th scope="row" className={cell + ' font-medium'}>{work}</th><td className={cell + ' whitespace-nowrap'}>{owner}</td><td className={cell}>{help}</td></tr>))}</tbody>
          </table>
        </div>
      </section>

      <section id="think-first">
        <h2>Think before you ask</h2>
        <p>The flow to aim for is: <strong>problem → you think → you propose → AI challenges → you decide → you build → AI reviews → you explain</strong>. The flow to avoid is problem → ask AI → copy → run → next.</p>
        <p>Before asking for an important solution:</p>
        <ul>{BEFORE.map(item => <li key={item}>{item}</li>)}</ul>
        <p>If you cannot yet explain what the problem is, do not ask for the whole implementation. Write a <Link className={docsLink} href={links.guide('task-brief')}>task brief</Link> once you can. When you have a choice to make, bring your reasoning and ask the assistant to attack it:</p>
        <PromptBlock label="Challenge my choice" value={challengePrompt} />
      </section>

      <section id="debug">
        <h2>Debug from a hypothesis</h2>
        <p>Do not paste an error into an assistant straight away. Read the full error, find where it starts, reproduce it, and form one hypothesis. Check the logs, data, configuration or code that hypothesis points to. Then ask the assistant to challenge your diagnosis rather than to fix the code.</p>
        <PromptBlock label="Check my hypothesis" value={debugPrompt} />
      </section>

      <section id="acceptance">
        <h2>Acceptance gate</h2>
        <p>Before you stage AI-generated code:</p>
        <ul>{GATE.map(item => <li key={item}>{item}</li>)}</ul>
        <p><strong>Never merge code you cannot explain.</strong> Passing tests show that a behavior works, not that you understand the implementation. <Link className={docsLink} href={links.guide('review')}>Review an AI change</Link> covers the diff and evidence checks.</p>
      </section>

      <section id="modes">
        <h2>Learning and delivery</h2>
        <p>Decide which mode a task is in before you start.</p>
        <dl className="grid gap-3">
          <div><dt>Learning mode</dt><dd>For a concept you are still learning. You think and write more and accept some struggle; the assistant gives hints, questions, review and small examples.</dd></div>
          <div><dt>Delivery mode</dt><dd>For work whose concepts you already understand. You own the requirement, design, constraints, review and final decision; the assistant generates boilerplate, repetitive code, tests and documentation.</dd></div>
        </dl>
        <p>The goal is not to type everything by hand forever. It is to avoid outsourcing thinking you still need to learn.</p>
      </section>

      <section id="warning-signs">
        <h2>Warning signs</h2>
        <p>If these happen often, change how you work with the assistant:</p>
        <ul>{SIGNS.map(item => <li key={item}>{item}</li>)}</ul>
        <p>At the end of a week, ask yourself which problem you solved mostly with your own reasoning, and which generated code you still could not explain. The Engineering Lab <ExternalLink href="https://henheang.site/lab/handbook">Agent Coding Handbook</ExternalLink> goes further on working with coding agents day to day.</p>
      </section>
    </DocsPage>
  );
}
