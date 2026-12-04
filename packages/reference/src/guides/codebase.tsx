import Link from 'next/link';
import { CommandBlock } from '../components/docs/command-block';
import { DocsPage, docsLink, ExternalLink } from '../components/docs/docs-page';
import { PromptBlock } from '../components/docs/prompt-block';
import type { GuideProps } from '../lib/guides';

export const meta = {
  title: 'Learn a new codebase',
  description: 'A reading order for an unfamiliar Spring and MyBatis project, where shared request handling hides, a routine for tracing a ticket to its SQL, and prompts that keep an assistant read-only.',
};

const outline = [
  ['rules', 'Before you start'],
  ['order', 'A reading order'],
  ['hidden', 'Where shared behavior lives'],
  ['ticket', 'Trace a ticket to its SQL'],
  ['with-ai', 'Onboard with an assistant'],
  ['notes', 'Keep learning notes'],
  ['check', 'Check yourself'],
] as const;

const ORDER = [
  ['README and build files', 'Read both, and trust the build files when they disagree: versions in documentation drift, versions in the manifest run.'],
  ['Modules and entry points', 'List the modules or applications, what each serves, and how they share code.'],
  ['Configuration and cross-cutting code', 'Filters, security, interceptors and exception handlers, before any controller. They explain behavior a controller cannot.'],
  ['One feature end to end', 'Pick a screen you can open and follow it from the browser request to the SQL and back.'],
  ['Its tests', 'Tests show what the authors thought mattered, and what nobody checked.'],
] as const;

const HIDDEN = [
  ['Servlet filter', 'Every request, before Spring MVC. Encoding, logging, input cleaning.'],
  ['Security filter chain', 'Authentication and access rules, before the controller.'],
  ['HandlerInterceptor', 'Around a controller method. Session checks, menu permissions, common model values.'],
  ['Request and response body advice', 'Rewrites request or response bodies, such as decryption or a common envelope.'],
  ['Aspect (AOP)', 'Around matching methods. Transactions, audit logs, timing.'],
  ['Exception handler', 'Turns exceptions into the error response or error page.'],
  ['MyBatis interceptor', 'Around SQL. Paging, data-scope conditions, SQL logging.'],
] as const;

const ticketRoutine = `1. Open the screen and note its exact name and the action.
2. In the browser DevTools Network tab, repeat the action and copy the request URL.
3. Search the code for that URL to find the controller method.
4. Follow controller → service → mapper interface.
5. Find the XML statement: namespace = the mapper interface, id = the method name.
6. Copy the SQL, fill in the parameters and run it against a local or test database.
7. Read the server log for that request: parameters, the executed SQL, any exception.
8. Search the other modules for the same URL, SQL or table before you change anything.`;

const onboardingPrompt = `I am new to this repository. Read-only: do not edit files, run migrations or call external systems.

1. Summarize the modules, the entry points and how they are built, citing the build files.
2. List the cross-cutting code (filters, security, interceptors, aspects, exception handlers) and what each does.
3. Trace [screen or endpoint] from the request to the SQL and back, citing each file and method.
4. Mark every claim VERIFIED (you read it), INFERRED (a guess from names or patterns) or NOT FOUND.
5. Suggest three questions I should ask a teammate, and the files to read before I change [area].`;

const notesPrompt = `Turn these notes into a learning note for myself.
Keep: the concept, how this project uses it, a fictional example, one question I still have.
Remove: company and product names, URLs, ticket numbers, customer data, credentials and internal identifiers.
Do not add facts I did not give you; mark gaps as questions.

Notes: [my notes]`;

const cell = 'px-4 py-2.5 align-top';

/** The "codebase" guide. Every link is built from the app's GuideLinks. */
export function CodebaseGuide({ links, nav }: GuideProps) {
  return (
    <DocsPage
      nav={nav}
      current={links.guide('codebase')}
      title="Learn a new codebase"
      summary="Read before you change. Start from the build and the cross-cutting code, follow one feature all the way down, and let an assistant map the territory without letting it touch anything."
      sections={outline}
    >
      <section id="rules">
        <h2>Before you start</h2>
        <ul>
          <li>Begin read-only. Understanding comes before the first edit, and the first edit comes with a plan.</li>
          <li>Use only the repositories, tools and assistants your team has approved for this code.</li>
          <li>Never paste credentials, customer data or connection strings into a prompt, and keep company code out of personal notes.</li>
          <li>Run things locally or in a test environment. Never point an experiment at a shared database.</li>
        </ul>
      </section>

      <section id="order">
        <h2>A reading order</h2>
        <ol>{ORDER.map(([step, text]) => <li key={step}><strong>{step}.</strong> {text}</li>)}</ol>
        <p>For how a request travels between browser and server in general, the Lab’s <ExternalLink href="https://henheang.site/lab/backend/client-server-http-request-lifecycle">client–server request lifecycle</ExternalLink> is a good primer.</p>
      </section>

      <section id="hidden">
        <h2>Where shared behavior lives</h2>
        <p>When a request behaves in a way its controller does not explain, the reason is usually one of these. Find where each is configured early on.</p>
        <div tabIndex={0} role="region" aria-label="Where shared request handling lives" className="overflow-x-auto rounded-lg border outline-none focus-visible:ring-2 focus-visible:ring-ring">
          <table className="w-full text-left text-sm">
            <thead className="bg-muted text-xs text-muted-foreground"><tr><th scope="col" className={cell}>Mechanism</th><th scope="col" className={cell}>Runs and typically does</th></tr></thead>
            <tbody className="divide-y">{HIDDEN.map(([name, text]) => (<tr key={name}><th scope="row" className={cell + ' font-medium'}>{name}</th><td className={cell}>{text}</td></tr>))}</tbody>
          </table>
        </div>
      </section>

      <section id="ticket">
        <h2>Trace a ticket to its SQL</h2>
        <p>Most work starts from a screen and a symptom. This routine gets from there to the statement that produced the data.</p>
        <CommandBlock caption="routine" label="Ticket-to-SQL routine" commands={ticketRoutine} />
        <p>Large projects often have several applications or modules sharing tables, and the same query copied between them. Step 8 is the one people skip, and the one that turns a fix into half a fix. <Link className={docsLink} href={links.guide('trace-feature')}>Trace a feature</Link> walks through a fictional example.</p>
      </section>

      <section id="with-ai">
        <h2>Onboard with an assistant</h2>
        <p>An assistant reads faster than you do, and it guesses with the same confidence it reads. Ask it to cite files and to label each claim, then check the citations yourself.</p>
        <PromptBlock label="Onboarding map, read-only" value={onboardingPrompt} />
        <p>Use what comes back as a map, not as knowledge. You know a part of the codebase when you can explain it without the map. The <Link className={docsLink} href={links.guide('work-prompts')}>prompt library</Link> has more prompts for the work that follows.</p>
      </section>

      <section id="notes">
        <h2>Keep learning notes</h2>
        <p>Write down what you learn in a form you can keep: the concept, how this project uses it, a fictional example and your open question. Remove anything that identifies the company or its customers.</p>
        <PromptBlock label="Sanitized learning note" value={notesPrompt} />
      </section>

      <section id="check">
        <h2>Check yourself</h2>
        <ul>
          <li>Which filter or interceptor runs first on a request, and what can it reject?</li>
          <li>Where does the transaction for your feature begin, and which writes does it cover?</li>
          <li>How do you find the exact SQL that ran for one request?</li>
          <li>Which other module uses the table you are about to change?</li>
          <li>Which test would fail if you broke the feature you traced?</li>
        </ul>
      </section>
    </DocsPage>
  );
}
