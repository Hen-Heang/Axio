import Link from 'next/link';
import { CommandBlock } from '../components/docs/command-block';
import { DocsPage, docsLink } from '../components/docs/docs-page';
import { PromptBlock } from '../components/docs/prompt-block';
import type { GuideProps } from '../lib/guides';

export const meta = {
  title: 'Follow one request',
  description: 'Trace a fictional expense approval through security, controller, service, mapper and database, then practice its failure cases in a sandbox of your own.',
};

const outline = [
  ['scenario', 'The scenario'],
  ['path', 'The path of one request'],
  ['failures', 'Failure walkthroughs'],
  ['race', 'Two approvers at once'],
  ['explain', 'Explain it back'],
  ['sandbox', 'Build it as a sandbox'],
  ['ai', 'Check an AI trace'],
] as const;

const PATH = [
  ['Security', 'Establish who is calling. A signed-in user is not automatically allowed to approve every expense.'],
  ['Controller', 'Receive the request, map it to a DTO and validate its shape. Keep approval rules out of the HTTP glue.'],
  ['Service', 'Load the expense, check this caller may decide this record, and enforce the allowed state change. The transaction boundary goes around the changes that must succeed together.'],
  ['Mapper or repository', 'With MyBatis, follow the mapper interface to its statement in the XML. With JPA, follow the repository call and look at the SQL it generates. They are alternatives, not layers to stack.'],
  ['Database', 'Write the decision and its audit entry in the same transaction. A Java check alone does not prove that a race is prevented.'],
  ['Response', 'Return a small response DTO. Keep internal fields and sensitive details out of errors and logs.'],
] as const;

const FAILURES = [
  ['Missing or invalid identity', 'Denied under the API’s authentication contract.'],
  ['Caller may not approve this expense', 'Denied, with no change to the expense or its history.'],
  ['Expense does not exist', 'The documented not-found response.'],
  ['Expense already decided', 'Rejected, or handled idempotently, as the contract says.'],
  ['Audit write fails', 'The expense update rolls back too.'],
  ['Two approvals race', 'Exactly one valid result, and one history entry.'],
] as const;

const guardedUpdate = `<update id="approve">
  UPDATE expense
     SET status = 'APPROVED', decided_by = #{approverId}
   WHERE id = #{id}
     AND status = 'SUBMITTED'
</update>`;

const SLICES = [
  ['POST /expenses', 'A valid amount, required fields, the caller’s identity.'],
  ['GET /expenses', 'Callers see only the records they may see.'],
  ['POST /expenses/{id}/approve', 'Role and record permission, the state rule, history written atomically.'],
  ['POST /expenses/{id}/reject', 'The reason and state rules in the contract.'],
  ['GET /expenses/{id}/history', 'Authorized access and a stable event order.'],
] as const;

const VERIFY = [
  'A positive amount is accepted; zero and negative amounts are rejected.',
  'A missing required field is rejected.',
  'An unknown ID is handled as documented.',
  'Missing identity, the wrong role and another user’s record are all denied.',
  'An invalid state change is rejected.',
  'A repeated action follows the documented rule.',
  'Concurrent decisions leave one valid outcome.',
  'A failed audit write rolls back the business update.',
] as const;

const tracePrompt = `Trace what happens when two approvers approve and reject the same submitted expense at the same time.
Cite the Java methods, the mapper statement and the test assertions you used.
Explain which database states are valid afterwards and how many history rows the test expects.
Mark anything you cannot verify from this checkout. This is a read-only review: do not edit files.`;

const cell = 'px-4 py-2.5 align-top';

/** The "follow-request" guide. Every link is built from the app's GuideLinks. */
export function FollowRequestGuide({ links, nav }: GuideProps) {
  return (
    <DocsPage
      nav={nav}
      current={links.guide('follow-request')}
      title="Follow one request"
      summary="Start with the business, not the annotation. Trace one fictional approval through every layer, predict its failures, and only then ask an assistant to explain it."
      sections={outline}
    >
      <section id="scenario">
        <h2>The scenario</h2>
        <p>An employee submits an expense. An authorized approver approves or rejects it. The system records the decision and its history. Everything here is fictional, and any reimbursement is simulated.</p>
        <ul>
          <li><strong>Employee</strong> creates and views their own expenses.</li>
          <li><strong>Approver</strong> decides the expenses they are allowed to review.</li>
          <li><strong>Backend</strong> enforces identity, permissions, state changes and a consistent audit trail.</li>
          <li><strong>Database</strong> persists the records and makes related changes atomic.</li>
        </ul>
      </section>

      <section id="path">
        <h2>The path of one request</h2>
        <p>Follow <code>POST /expenses/42/approve</code>:</p>
        <ol>{PATH.map(([step, text]) => <li key={step}><strong>{step}.</strong> {text}</li>)}</ol>
        <p>Any of the first four steps can reject the request. A rejection must leave the database exactly as it was.</p>
      </section>

      <section id="failures">
        <h2>Failure walkthroughs</h2>
        <p>Define the expected behavior for each case before writing code, then turn each one into a test.</p>
        <div tabIndex={0} role="region" aria-label="Failure cases and expected behavior" className="overflow-x-auto rounded-lg border outline-none focus-visible:ring-2 focus-visible:ring-ring">
          <table className="w-full text-left text-sm">
            <thead className="bg-muted text-xs text-muted-foreground"><tr><th scope="col" className={cell}>Situation</th><th scope="col" className={cell}>Expected behavior</th></tr></thead>
            <tbody className="divide-y">{FAILURES.map(([situation, expected]) => (<tr key={situation}><th scope="row" className={cell + ' font-medium'}>{situation}</th><td className={cell}>{expected}</td></tr>))}</tbody>
          </table>
        </div>
      </section>

      <section id="race">
        <h2>Two approvers at once</h2>
        <p>Reading the status in Java and then writing it is not enough: both requests can read <code>SUBMITTED</code> before either writes. Put the condition in the write itself and check how many rows changed.</p>
        <CommandBlock caption="ExpenseMapper.xml (fictional)" label="Fictional guarded update" commands={guardedUpdate} />
        <p>If the update reports one row, this request won. If it reports zero, someone else decided first, and the service should return the documented conflict without writing history. In PostgreSQL’s default isolation level the second update waits for the first, then re-checks the <code>WHERE</code> clause against the committed row. <code>SELECT … FOR UPDATE</code> is the alternative when you must read before deciding.</p>
        <p>Prove it with a test that runs both decisions together and asserts the final status and the number of history rows, not just the HTTP responses.</p>
      </section>

      <section id="explain">
        <h2>Explain it back</h2>
        <ul>
          <li>Which checks belong in the service even though the route is protected?</li>
          <li>Where does the transaction begin and end?</li>
          <li>How would you find the exact SQL that ran?</li>
          <li>Which test proves that a failure leaves no partial data?</li>
        </ul>
      </section>

      <section id="sandbox">
        <h2>Build it as a sandbox</h2>
        <p>Build the flow once in a personal repository with fictional data, one slice at a time. A suggested stack is Java, Spring Boot, MyBatis, PostgreSQL and JUnit; confirm compatible versions when you start. Never use company code, real records or real payment calls.</p>
        <div tabIndex={0} role="region" aria-label="Endpoint slices" className="overflow-x-auto rounded-lg border outline-none focus-visible:ring-2 focus-visible:ring-ring">
          <table className="w-full text-left text-sm">
            <thead className="bg-muted text-xs text-muted-foreground"><tr><th scope="col" className={cell}>Slice</th><th scope="col" className={cell}>What it must prove</th></tr></thead>
            <tbody className="divide-y">{SLICES.map(([api, proof]) => (<tr key={api}><th scope="row" className={cell + ' whitespace-nowrap font-mono text-[0.8125rem] font-normal'}>{api}</th><td className={cell}>{proof}</td></tr>))}</tbody>
          </table>
        </div>
        <p>Move through four gates in order:</p>
        <dl className="grid gap-3">
          <div><dt>A · Design</dt><dd>Draw the actors and allowed state changes. Write the DTOs and error contracts. Choose MyBatis or JPA. Decide the rules for ownership, repeated actions and concurrency.</dd></div>
          <div><dt>B · Implement</dt><dd>Submit and list first, then approve and reject. Keep each update and its audit write in one transaction. Keep secrets out of source and logs.</dd></div>
          <div><dt>C · Verify</dt><dd>Write a test for each case below. Until it runs and passes, it is a plan, not a result.</dd></div>
          <div><dt>D · Explain</dt><dd>A README that says how to run it and its tests; evidence with the command, date and result; one bug with its cause and regression test.</dd></div>
        </dl>
        <ul>{VERIFY.map(item => <li key={item}>{item}</li>)}</ul>
      </section>

      <section id="ai">
        <h2>Check an AI trace against yours</h2>
        <p>Only after you have traced the flow yourself, ask an assistant to trace it too, and compare. Score its answer with the <Link className={docsLink} href={links.guide('work-prompts', 'evaluate')}>four-point check</Link>: is the rule right, do the citations exist, does it point to a real test, and does it say what it could not verify?</p>
        <PromptBlock label="Trace a race, read-only" value={tracePrompt} />
        <p>For tracing a filter or listing change through MyBatis, see <Link className={docsLink} href={links.guide('trace-feature')}>Trace a feature</Link>.</p>
      </section>
    </DocsPage>
  );
}
