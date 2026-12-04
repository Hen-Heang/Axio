import Link from 'next/link';
import { CommandBlock } from '../components/docs/command-block';
import { DocsPage, docsLink } from '../components/docs/docs-page';
import { PromptBlock } from '../components/docs/prompt-block';
import type { GuideProps } from '../lib/guides';

export const meta = {
  title: 'Debug systematically',
  description: 'A seven-step method for finding a bug, how to read a Java stack trace, the first places to look in a Spring and MyBatis application, and where an assistant helps.',
};

const outline = [
  ['method', 'Seven steps'],
  ['stack-trace', 'Read a stack trace'],
  ['first-places', 'First places to look'],
  ['with-ai', 'Where AI helps'],
  ['finish', 'Finish properly'],
] as const;

const STEPS = [
  ['Reproduce it', 'Make it happen again on purpose. If it is intermittent, log enough to catch the next occurrence.'],
  ['Compare expected and actual', 'Write down what should happen, what does happen, and the exact difference.'],
  ['Read the error', 'Read the whole message and the top of the stack trace. Find the first line that is your code.'],
  ['Isolate it', 'Narrow the input, the data or the code path until the smallest case still fails.'],
  ['Form one hypothesis', '“I think X causes Y because Z.” One at a time, specific enough to be wrong.'],
  ['Test the hypothesis', 'Use the debugger, a log line or a query to confirm or reject it. Rejected is progress too.'],
  ['Fix, verify, record', 'Fix the cause, not the symptom. Add a test that failed before the fix. Write down what you learned.'],
] as const;

const trace = `java.lang.NullPointerException: Cannot invoke "String.length()" because "name" is null
    at com.example.expense.ExpenseService.describe(ExpenseService.java:25)
    at com.example.expense.ExpenseController.detail(ExpenseController.java:42)
    at org.springframework.web.method.support.InvocableHandlerMethod.doInvoke(...)
    ...`;

const PLACES = [
  ['An error page or a generic “system error”', 'An unexpected exception. Find its stack trace in the server log; many applications return rule failures as 400 and everything else as 500 through one global handler.'],
  ['A list that is empty or missing rows', 'An added condition, a shared data-scope filter, an inner join that should be outer, or = where IS NULL was meant. See the empty-list checklist.'],
  ['A value that will not bind', 'Formatted input, such as a number with thousands separators, failing to bind to a numeric field.'],
  ['Special characters arriving changed', 'An input filter that rewrites requests before the controller sees them.'],
  ['Behavior the controller does not explain', 'Filters, interceptors, aspects and exception handlers. Read their configuration before the controller.'],
  ['A fix that works in one app but not another', 'The same code or SQL duplicated in a second module or application.'],
] as const;

const diagnosePrompt = `Observed: [actual result and sanitized error].
Expected: [expected result].
Reproduction: [steps and input].
Environment: [relevant versions; local or test].

Investigate read-only first. Rank the likely causes using the evidence.
If the cause is not established, propose the smallest diagnostic step.
Once it is, propose a minimal fix and a regression test.
Do not weaken validation, disable tests or hide the error to make it pass.`;

const cell = 'px-4 py-2.5 align-top';

/** The "debugging" guide. Every link is built from the app's GuideLinks. */
export function DebuggingGuide({ links, nav }: GuideProps) {
  return (
    <DocsPage
      nav={nav}
      current={links.guide('debugging')}
      title="Debug systematically"
      summary="Guessing feels fast and rarely is. Reproduce, compare, isolate, then test one hypothesis at a time, and use an assistant to challenge your diagnosis rather than to replace it."
      sections={outline}
    >
      <section id="method">
        <h2>Seven steps</h2>
        <ol>{STEPS.map(([step, text]) => <li key={step}><strong>{step}.</strong> {text}</li>)}</ol>
        <p>If you cannot reproduce it yet, everything after step 1 is speculation. Say so when you report it.</p>
      </section>

      <section id="stack-trace">
        <h2>Read a stack trace</h2>
        <CommandBlock caption="server log (fictional)" label="Fictional stack trace" commands={trace} />
        <ol>
          <li><strong>Type:</strong> <code>NullPointerException</code>, so a value was null where it should not be.</li>
          <li><strong>Message:</strong> it names the variable, <code>name</code>.</li>
          <li><strong>Where it broke:</strong> the first frame, <code>ExpenseService.java:25</code>. Open that line.</li>
          <li><strong>How it got there:</strong> the next frames are the call chain, here from the controller’s <code>detail</code> method.</li>
          <li><strong>Skip the framework:</strong> frames from Spring, the JDK or reflection rarely hold the cause. Look for your own package.</li>
        </ol>
        <p>With a wrapped exception, scroll to the last <code>Caused by:</code>. That is usually the original failure.</p>
      </section>

      <section id="first-places">
        <h2>First places to look</h2>
        <p>In a Spring and MyBatis application, these symptoms have usual suspects:</p>
        <div tabIndex={0} role="region" aria-label="Symptoms and where to look first" className="overflow-x-auto rounded-lg border outline-none focus-visible:ring-2 focus-visible:ring-ring">
          <table className="w-full text-left text-sm">
            <thead className="bg-muted text-xs text-muted-foreground"><tr><th scope="col" className={cell}>Symptom</th><th scope="col" className={cell}>Look first at</th></tr></thead>
            <tbody className="divide-y">{PLACES.map(([symptom, where]) => (<tr key={symptom}><th scope="row" className={cell + ' font-medium'}>{symptom}</th><td className={cell}>{where}</td></tr>))}</tbody>
          </table>
        </div>
        <p>For empty or wrong lists, the <Link className={docsLink} href={links.guide('trace-feature', 'empty-list')}>empty-list checklist</Link> walks through the order.</p>
      </section>

      <section id="with-ai">
        <h2>Where AI helps</h2>
        <p>Do not paste an error into an assistant before you have read it. Bring your reproduction and your hypothesis, and ask it to rank causes from the evidence or to challenge your diagnosis. <Link className={docsLink} href={links.guide('own-decisions', 'debug')}>Debug from a hypothesis</Link> has a prompt for the second case.</p>
        <PromptBlock label="Diagnose a bug, read-only first" value={diagnosePrompt} />
        <p>After two fixes that did not work, stop and <Link className={docsLink} href={links.guide('review', 'drift')}>recover the session</Link> instead of asking for a third.</p>
      </section>

      <section id="finish">
        <h2>Finish properly</h2>
        <ul>
          <li>The regression test fails without the fix and passes with it.</li>
          <li>The related tests still pass, and you say which paths remain untested.</li>
          <li>You can state the root cause in one sentence, separately from the symptom.</li>
          <li>You wrote one line about what you learned, where you will find it next time.</li>
        </ul>
      </section>
    </DocsPage>
  );
}
