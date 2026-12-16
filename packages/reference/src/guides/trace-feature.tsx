import Link from 'next/link';
import { CommandBlock } from '../components/docs/command-block';
import { DocsPage, ExternalLink, docsLink } from '../components/docs/docs-page';
import type { GuideProps } from '../lib/guides';
import { PromptBlock } from '../components/docs/prompt-block';

const outline = [
  ['why', 'Why trace first'],
  ['checklist', 'Tracing checklist'],
  ['walkthrough', 'Fictional walkthrough'],
  ['live', 'Is this code actually live?'],
  ['empty-list', 'Debug an empty list'],
  ['labels', 'Verified, inferred, not found'],
  ['prompt', 'Ask the assistant to trace'],
] as const;

const LIVE = [
  ['A statement ID in mapper XML is not proof of use.', 'Search for a Java caller. Old statements often stay in the XML after the logic moved elsewhere.'],
  ['Commented-out SQL lives inside the XML too.', 'A grep count includes it. Open the file before trusting a match.'],
  ['README files drift.', 'Compare the versions they state with the build file and the configuration.'],
  ['Name-based transaction rules hide behavior.', 'If transactions are applied by a method-name pattern, check that pattern: a method outside it runs without one.'],
  ['Environment branches hide production-only code.', 'Search for where the active environment is read, and read each branch.'],
] as const;

const EMPTY_LIST = [
  <>Find the SQL that actually ran. With the mapper package logged at DEBUG, MyBatis logs the prepared statement and its parameters. Run that query yourself against a local database.</>,
  <>Check each <code>{'<if>'}</code> that was added. A blank search box sends <code>{"''"}</code>, not null.</>,
  <>Check any shared scope fragment. A fallback such as <code>AND 1=0</code> is deliberately empty for users without a scope.</>,
  <>Check for an <code>INNER JOIN</code> that should be a <code>LEFT JOIN</code>, and for <code>=</code> used where <code>IS NULL</code> was meant.</>,
  <>If the total and the list disagree, the count query is missing a condition the list query has. Share the <code>WHERE</code> clause with <code>{'<sql>'}</code> and <code>{'<include>'}</code>.</>,
] as const;

export const meta = {
  title: 'Trace a feature before changing it',
  description: 'Follow one request from controller to service to MyBatis SQL before asking an assistant to change it, with a fictional Spring Boot example.'
};

const CHECKLIST = [
  ['Entry point', 'The route, event handler or scheduled job that starts the flow.'],
  ['Controller or handler', 'How request parameters are bound, validated and passed on.'],
  ['Service', 'Business rules, authorization checks and transaction boundaries.'],
  ['Mapper, repository or DAO', 'The statement that runs, its parameters, and how rows are scoped, ordered and paged.'],
  ['Database and integrations', 'Tables touched, and any external call or side effect.'],
  ['Response and errors', 'What the caller gets on success, on bad input and on failure.'],
  ['Tests', 'Which tests cover the flow today, and which would catch your change breaking it.'],
] as const;

const search = `git grep -n "/transactions" -- "*.java"
git grep -n "listTransactions" -- "*.java"
git grep -n "TransactionMapper" -- "*.java" "*.xml"`;

const controller = `@GetMapping("/transactions")
public List<TransactionResponse> list(@RequestParam(required = false) String status) {
    return transactionService.listTransactions(status);
}`;

const mapperXml = `<select id="findTransactions" resultType="TransactionRow">
  SELECT id, status, amount, created_at
  FROM transactions
  WHERE account_id = #{accountId}
  <if test="status != null and status != ''">
    AND status = #{status}
  </if>
  ORDER BY created_at DESC, id DESC
</select>`;

const tracePrompt = `Explain [feature] in this repository without editing files.
Start with its purpose, then walk through one example request:
controller → service → mapper or repository → SQL → response.
Give a file and line for each material claim.
Label each claim VERIFIED (seen in code), INFERRED, or NOT FOUND.
List the tests that cover this flow today.
End with three questions that test my understanding.`;

/** The "trace-feature" guide. Every link is built from the app's GuideLinks. */
export function TraceFeatureGuide({ links, nav }: GuideProps) {
  return (
    <DocsPage
      nav={nav} current={links.guide('trace-feature')}
      title="Trace a feature before changing it"
      summary="Before asking an assistant to change a flow, follow one request through it yourself. You will write a better brief and recognize a wrong diff when you see one."
      sections={outline}
    >
      <section id="why">
        <h2>Why trace first</h2>
        <p>An assistant can produce a plausible change to code neither of you has read. Tracing one request end to end tells you which files should change, which behavior must survive, and which test would notice a regression. It also turns “add a filter” into acceptance checks you can state.</p>
        <p>This page uses the fictional transaction list from the <Link className={docsLink} href={links.guide('daily-git')}>daily Git workflow</Link>. AX Harness does not ship a Spring Boot application; the code below is for reading, not running.</p>
      </section>

      <section id="checklist">
        <h2>Tracing checklist</h2>
        <p>Not every project uses these layers. Confirm the real ones before assuming a controller–service–mapper split.</p>
        <dl className="grid gap-3">
          {CHECKLIST.map(([term, text]) => (<div key={term}><dt>{term}</dt><dd>{text}</dd></div>))}
        </dl>
      </section>

      <section id="walkthrough">
        <h2>Fictional walkthrough</h2>
        <p>Start by finding the route and the names it leads to. These searches run in the project repository and only read tracked files.</p>
        <CommandBlock label="Find the route, service method and mapper" commands={search} />
        <h3>1. Controller</h3>
        <p>The controller binds the query parameter and hands it to the service. Note whether the parameter is optional and how blank input is treated today: your change must follow that existing contract.</p>
        <CommandBlock caption="TransactionController.java (fictional)" label="Fictional controller method" commands={controller} />
        <h3>2. Service</h3>
        <p>In <code>TransactionService.listTransactions</code>, look for validation of the status value, the account scoping that limits rows to the caller, and any <code>@Transactional</code> boundary. Changing a filter must not weaken the scoping.</p>
        <h3>3. Mapper and SQL</h3>
        <p>Match the Java method in <code>TransactionMapper.java</code> to the statement ID and namespace in <code>TransactionMapper.xml</code>. Read the existing <code>WHERE</code> scope, ordering and paging before touching anything.</p>
        <CommandBlock caption="TransactionMapper.xml (fictional)" label="Fictional MyBatis statement" commands={mapperXml} />
        <p>Two details matter here. <code>{'#{status}'}</code> binds a parameter, so the value is never spliced into the SQL; <code>{'${status}'}</code> would be. And the <code>{'<if>'}</code> keeps the omitted-status query identical to today’s, which is the regression check that matters most. It tests for an empty string as well as null, because an empty search box sends <code>{"''"}</code>; checking only <code>!= null</code> would filter for a blank status and return nothing.</p>
        <p>Two more MyBatis details catch AI-written changes. A comparison such as <code>{'<='}</code> must sit inside <code>{'<![CDATA[ … ]]>'}</code>, or the XML fails to parse and the application does not start. An empty list passed to <code>{'<foreach>'}</code> produces <code>IN ()</code>, a syntax error, so guard it with an <code>{'<if>'}</code> on the list’s size.</p>
        <h3>4. Response and tests</h3>
        <p>Confirm the response shape and order, then find the test that covers this endpoint. If there is none, the first acceptance check is to add one that passes before the change.</p>
      </section>

      <section id="live">
        <h2>Is this code actually live?</h2>
        <p>Older codebases keep code that no longer runs. An assistant that finds a matching statement will happily change it. Before trusting a match, check:</p>
        <dl className="grid gap-3">
          {LIVE.map(([term, text]) => (<div key={term}><dt>{term}</dt><dd>{text}</dd></div>))}
        </dl>
        <p>Read the filter and interceptor configuration early, too. It explains behavior that the controllers do not show.</p>
      </section>

      <section id="empty-list">
        <h2>Debug an empty list</h2>
        <p>The “status with no matching rows” case should return an empty list. When a list is empty and should not be, check in this order:</p>
        <ol>{EMPTY_LIST.map((item, index) => <li key={index}>{item}</li>)}</ol>
      </section>

      <section id="labels">
        <h2>Verified, inferred, not found</h2>
        <p>Label every claim, whether you or the assistant made it:</p>
        <ul>
          <li><strong>Verified</strong> — you saw it in the code, with a file and line.</li>
          <li><strong>Inferred</strong> — it follows from what you saw, but you did not see it directly.</li>
          <li><strong>Not found</strong> — you looked and it is not there. Say where you looked.</li>
        </ul>
        <p>An assistant’s explanation is a hypothesis until you have checked it against the files. Inferred claims are where wrong changes start.</p>
      </section>

      <section id="prompt">
        <h2>Ask the assistant to trace</h2>
        <p>Run this read-only before any implementation prompt. Compare its trace with your own and resolve the differences first.</p>
        <PromptBlock label="Trace a feature prompt" value={tracePrompt} />
        <p>Then write the change request with the <Link className={docsLink} href={links.guide('task-brief')}>task brief template</Link>. The Engineering Lab’s <ExternalLink href="https://henheang.site/lab/backend/client-server-http-request-lifecycle">client–server and HTTP request lifecycle</ExternalLink> lesson follows a request through the Spring Security filter chain, the service transaction and MyBatis in more depth.</p>
      </section>
    </DocsPage>
  );
}
