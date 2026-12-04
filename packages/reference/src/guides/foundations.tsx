import Link from 'next/link';
import { DocsPage, docsLink } from '../components/docs/docs-page';
import type { GuideProps } from '../lib/guides';

export const meta = {
  title: 'Engineering foundations',
  description: 'The backend skills to own before leaning on AI, how to tell when you have them, and a study loop that builds evidence rather than confidence.',
};

const outline = [
  ['why', 'Why foundations first'],
  ['baseline', 'Start with a baseline'],
  ['core', 'Six areas to own'],
  ['breadth', 'Deep, working, later'],
  ['levels', 'Measure evidence'],
  ['loop', 'A study loop'],
] as const;

const BASELINE = [
  'Explain an interface and show one implementation.',
  'Choose a collection for lookup by ID, and say why.',
  'Trace an HTTP request from controller to SQL.',
  'Explain why an approval needs both a transaction and a permission check.',
  'Describe a test that catches an invalid state change.',
] as const;

const CORE = [
  {
    id: 'domain',
    title: 'A. Business rules and domain modeling',
    points: [
      'Identify actors, permissions, records and valid state changes before editing code.',
      'Write the invariants down: no duplicate payout, a limit is never exceeded, a user never reads another user’s records.',
      'Keep approval, the transaction record and any money movement apart, and say what success means at each one.',
      'Know the awkward edges: rounding, cancellation and reversal, effective dates, time zones.',
    ],
    exit: 'Explain one business flow in plain language, draw its states, and write five failure cases before implementing it.',
  },
  {
    id: 'spring',
    title: 'B. Java and the Spring request and transaction model',
    points: [
      'Java: equality and collections, exceptions, null handling, immutability, BigDecimal, date and time, concurrency basics.',
      'Spring: dependency injection, binding and validation, filters and interceptors, exception handling, the security filter order.',
      'Transactions: how they are actually applied, self-invocation, rollback rules, propagation, and what a slow call inside one costs.',
      'MyBatis: mapper-to-XML binding, parameter safety, dynamic SQL and affected-row counts. JPA: entity lifecycle, fetching and N+1.',
    ],
    exit: 'Trace browser → controller → service → mapper → SQL → response, predict exactly which writes survive a failure, and verify the prediction locally.',
  },
  {
    id: 'sql',
    title: 'C. SQL, data integrity and concurrency',
    points: [
      'Joins, NULL behavior, aggregation, window functions and a deterministic “latest record”.',
      'Constraints and indexes; reading a plan with EXPLAIN; spotting row multiplication and wrong totals.',
      'Isolation, guarded updates, unique constraints, row locks and deadlocks.',
      'Idempotency: a repeated identical request is a different problem from two requests competing for one limit. A transaction alone solves neither.',
    ],
    exit: 'Run two synthetic requests at once, assert the invariant and the final history, and explain why the protection covers every competing writer.',
  },
  {
    id: 'security',
    title: 'D. Application security and privacy',
    points: [
      'Authentication says who; authorization says whether this identity may do this to this record. A valid token is not permission.',
      'Enforce ownership, role and data scope on the server and on every data path. Hiding a button is not enforcement.',
      'Know CSRF, XSS, SQL injection, CORS, secret handling and log redaction, and the difference between encrypting, hashing and masking.',
    ],
    exit: 'Write an access matrix and negative tests for anonymous, wrong user, wrong role and expired credentials.',
  },
  {
    id: 'integration',
    title: 'E. Integration reliability',
    points: [
      'A local rollback cannot undo a call to another system.',
      'A timeout means the result is unknown, not that it failed. Check the status before retrying anything unsafe.',
      'Know idempotency keys, duplicate delivery, retry with backoff, partial processing and compensation.',
    ],
    exit: 'Describe recovery for a crash before sending, after the other system succeeded but before the local commit, and halfway through a multi-part operation.',
  },
  {
    id: 'testing',
    title: 'F. Testing, debugging and safe change',
    points: [
      'Unit tests for rules; integration tests against a real database for SQL and transactions; browser tests for critical journeys.',
      'Check the persisted state, not only the HTTP status. Synchronize concurrency tests deliberately instead of sleeping.',
      'Debug with request IDs, redacted logs, stack traces and a minimal reproduction. Separate the cause from the symptom.',
    ],
    exit: 'Reproduce a defect, add a test that fails before the fix, make the narrow fix, and name the paths still untested.',
  },
] as const;

const BREADTH = [
  ['Deep: own it', 'The six areas above. You can explain, implement, test, diagnose and defend a trade-off without taking an AI answer on trust.'],
  ['Working: deliver with it', 'Frontend data flow and states, operations basics (Linux, HTTP and TLS, containers, CI, logs), module boundaries and API contracts, AI-assisted engineering with permissions and review.'],
  ['Later: when a need appears', 'Message brokers, caches, Kubernetes, microservices, RAG and model serving, multi-agent systems. Add them for a measured requirement, not as decoration.'],
] as const;

const LEVELS = [
  ['0 · Recognize', 'You have heard the term.'],
  ['1 · Explain', 'You can explain it using an example from your own project.'],
  ['2 · Implement', 'You can build a small example and justify the approach.'],
  ['3 · Verify', 'You can reproduce failures, test the invariant and diagnose the result.'],
  ['4 · Own', 'You can review someone else’s change, reason about the impact across modules, and teach the trade-offs.'],
] as const;

const cell = 'px-4 py-2.5 align-top';

/** The "foundations" guide. Every link is built from the app's GuideLinks. */
export function FoundationsGuide({ links, nav }: GuideProps) {
  return (
    <DocsPage
      nav={nav}
      current={links.guide('foundations')}
      title="Engineering foundations"
      summary="AI makes you faster at work you understand. Own a small core deeply, know when you have it, and study in a way that leaves evidence behind."
      sections={outline}
    >
      <section id="why">
        <h2>Why foundations first</h2>
        <p>An assistant can write a controller, a mapper and a test in minutes. It cannot tell you whether the transaction boundary is right, whether a race can double-approve a record, or whether the user is allowed to see the row. Those judgments are yours, and they rest on a handful of fundamentals.</p>
        <p>“Deep” here means you can explain, implement, test, diagnose and defend a trade-off. It does not mean memorizing every API. See <Link className={docsLink} href={links.guide('own-decisions')}>Keep the decisions</Link> for how to divide the work with an assistant.</p>
      </section>

      <section id="baseline">
        <h2>Start with a baseline</h2>
        <p>Without notes, try each of these. Begin studying at the first one you cannot explain and demonstrate comfortably.</p>
        <ul>{BASELINE.map(item => <li key={item}>{item}</li>)}</ul>
      </section>

      <section id="core">
        <h2>Six areas to own</h2>
        <p>Each area ends with an exit test: a concrete thing to do that shows you have it. Passing it once in a fictional sandbox counts; reading about it does not.</p>
        {CORE.map(area => (
          <div key={area.id} className="grid gap-2">
            <h3>{area.title}</h3>
            <ul className="list-disc pl-5 marker:text-primary">{area.points.map(point => <li key={point}>{point}</li>)}</ul>
            <p className="rounded-md border-l-2 border-primary bg-accent/50 px-3 py-2 text-sm"><strong>Exit test:</strong> {area.exit}</p>
          </div>
        ))}
        <p><Link className={docsLink} href={links.guide('follow-request')}>Follow one request</Link> practices A, B, C and F on one fictional flow.</p>
      </section>

      <section id="breadth">
        <h2>Deep, working, later</h2>
        <p>You cannot master everything at once. Decide the depth each topic needs today.</p>
        <dl className="grid gap-3">
          {BREADTH.map(([term, text]) => (<div key={term}><dt>{term}</dt><dd>{text}</dd></div>))}
        </dl>
        <p>Working knowledge does not make safety optional. If you own a frontend authorization boundary or a release, go deeper there before shipping.</p>
      </section>

      <section id="levels">
        <h2>Measure evidence, not confidence</h2>
        <p>Score each of the six areas. Aim for level 3 across all of them, and level 4 in the area your work depends on most.</p>
        <div tabIndex={0} role="region" aria-label="Skill levels" className="overflow-x-auto rounded-lg border outline-none focus-visible:ring-2 focus-visible:ring-ring">
          <table className="w-full text-left text-sm">
            <thead className="bg-muted text-xs text-muted-foreground"><tr><th scope="col" className={cell}>Level</th><th scope="col" className={cell}>Evidence</th></tr></thead>
            <tbody className="divide-y">{LEVELS.map(([level, evidence]) => (<tr key={level}><th scope="row" className={cell + ' whitespace-nowrap font-medium'}>{level}</th><td className={cell}>{evidence}</td></tr>))}</tbody>
          </table>
        </div>
        <p>A ticked checkbox is a reminder, not proof. Record the command, the date, the result and what stayed untested.</p>
      </section>

      <section id="loop">
        <h2>A study loop</h2>
        <p>One hour, one question, one piece of evidence:</p>
        <ol>
          <li><strong>10 minutes:</strong> recall yesterday’s concept before opening your notes.</li>
          <li><strong>15 minutes:</strong> read one lesson, ideally on something you met in real code.</li>
          <li><strong>25 minutes:</strong> implement or test one small behavior. Predict the result before running it.</li>
          <li><strong>10 minutes:</strong> write down the result and one open question.</li>
        </ol>
        <p>Track progress in plain words: <em>read</em>, <em>explain</em>, <em>build</em>, <em>verify</em>, <em>review again</em>. If you have less time, finish a smaller slice. Do not open another course to avoid a hard exercise.</p>
        <p>Use an assistant in learning mode: ask for hints, questions and review rather than the finished answer. <Link className={docsLink} href={links.guide('work-prompts', 'learn')}>The learning prompt</Link> is a good start.</p>
      </section>
    </DocsPage>
  );
}
