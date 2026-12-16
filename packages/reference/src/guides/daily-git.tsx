import Link from 'next/link';
import { CommandBlock } from '../components/docs/command-block';
import { DocsPage, ExternalLink, docsLink } from '../components/docs/docs-page';
import type { GuideProps } from '../lib/guides';
import { PromptBlock as Prompt } from '../components/docs/prompt-block';
import sandboxTestCommands from './sandbox-test-commands.json';

const outline = [
  ['branch', 'Start from a clean base'],
  ['task', 'Define the task'],
  ['spring-example', 'Trace the Spring example'],
  ['adopt', 'Adopt the sandbox'],
  ['implement', 'Guide the implementation'],
  ['verify', 'Verify the behavior'],
  ['review', 'Review and stage the diff'],
] as const;

export const meta = { title: 'Daily Git workflow with AX Harness', description: 'Add a status filter in a disposable Git repository and review the AI change with AX Harness.'
};

const seed = `mkdir ax-transactions-sandbox
cd ax-transactions-sandbox
git init -b main
git config user.name "Sandbox Developer"
git config user.email "sandbox@example.invalid"
printf '%s\\n' '{"name":"ax-transactions-sandbox","private":true,"type":"module","scripts":{"test":"node --test"}}' > package.json
cat > transactions.js <<'EOF'
const rows = [
  { id: 1, status: 'POSTED' },
  { id: 2, status: 'PENDING' },
];

export function listTransactions() {
  return rows;
}
EOF
git add -- package.json transactions.js
git commit -m "Seed fictional transactions"`;

const implementationPrompt = `Read the repository instructions and only the files relevant to transaction listing.
First identify the files and explain the current behavior. Describe your planned diff.
Add an optional status filter. Omitted status preserves the existing rows and order.
POSTED returns only transaction 1; CANCELLED returns an empty list.
Keep the diff small. Preserve the existing response shape and avoid unrelated changes.
Use the existing test runner. Summarize the edits and tell me what was and wasn't run.
Leave staging, committing, and pushing to me.`;

const reviewPrompt = `Review the current working diff and any new tests without editing.
Look for correctness issues, regressions, and verification gaps.
Check omitted status, matching status, no matching rows, and existing ordering.
For each finding give a file and line, consequence, and suggested fix.
Separate observed test evidence from assumptions and checks still needed.`;


/** The "daily-git" guide. Every link is built from the app's GuideLinks. */
export function DailyGitGuide({ links, nav }: GuideProps) {
  return (
    <DocsPage nav={nav} current={links.guide('daily-git')} title="Daily Git workflow with AX Harness" summary="Add an optional transaction filter. Finish with a staged diff you can explain, the tests that support it, and the checks that remain open." sections={outline}>
      <section id="branch">
        <h2>Start from a clean base</h2>
        <p>Complete <Link className={docsLink} href={links.install}>Getting Started</Link> first. Run the following in Bash or Git Bash from a parent directory outside the AX Harness checkout. It creates a disposable Node repo with fictional data and a baseline commit. Use a fresh directory name if this one exists.</p>
        <CommandBlock commands={seed} label="Create the disposable transaction repository" />
        <p>From here, run every command in the project repo. In another project, substitute the intended base for <code>main</code>. In short status, the line starting with <code>##</code> shows the branch. Any file lines below it indicate local changes. The first column shows staged changes, the second shows unstaged changes, and <code>??</code> marks untracked files. Preserve existing work and use a clean checkout for this task.</p>
        <CommandBlock commands={`git status --short --branch
git diff --stat
git diff --cached --stat`} label="Inspect your starting branch and local changes" />
        <CommandBlock commands={`git switch main
git status --short --branch
git switch -c feat/transaction-status`} label="Create the task branch from the clean base" />
      </section>
      <section id="task">
        <h2>Define the task</h2>
        <p>Let callers narrow the transaction list by an optional, valid status. Keep the response shape and order. The fictional data contains one <code>POSTED</code> row and one <code>PENDING</code> row.</p>
        <ul>
          <li>Omit status and get both existing rows, in the same order.</li>
          <li>Request <code>POSTED</code> and get only transaction 1.</li>
          <li>Request <code>CANCELLED</code>, a valid status absent from the fixture, and get an empty list.</li>
        </ul>
        <p>Changing validation, pagination, or the data model is outside this task. In the runnable Node sandbox, <code>transactions.js</code> contains the entire path from <code>listTransactions()</code> to the two in-memory rows.</p>
      </section>
      <section id="spring-example">
        <h2>Trace the Spring Boot/MyBatis example</h2>
        <p>This is a fictional translation of the same task. Follow the trace in a Spring sandbox of your own, or use the runnable Node exercise on this page. <Link className={docsLink} href={links.guide('trace-feature')}>Trace a feature before changing it</Link> explains the method in more depth.</p>
        <ol>
          <li>Find <code>GET /transactions</code> in <code>TransactionController.java</code>. Identify existing query arguments and how the controller maps them into the service call.</li>
          <li>Open <code>TransactionService.java</code> and trace <code>listTransactions</code>. Check how it handles request validation, calls the mapper and builds the response.</li>
          <li>Find <code>TransactionMapper.java</code> and the matching statement ID and namespace in <code>TransactionMapper.xml</code>. Read existing row scope, ordering and paging before touching the SQL.</li>
          <li>Pass the optional status through the layers and bind it with <code>{'#{status}'}</code> using a named mapper parameter or an existing parameter object. Add the predicate only for a present valid status. Check how the endpoint already treats blank input and follow that contract.</li>
        </ol>
        <p>For a Maven-wrapper sample with an integration test named <code>TransactionEndpointTest</code>, run <code>./mvnw -Dtest=TransactionEndpointTest test</code> from that sample’s root. The test should exercise the HTTP endpoint with a local test datasource and assert the three result sets above, including the existing sort order. The Harness checkout contains no such sample or test.</p>
      </section>
      <section id="adopt">
        <h2>Adopt the sandbox</h2>
        <p>This dependency-free exercise uses <code>nextjs-react</code> as an explicit Node profile and only runs the test gate. The inventory will report that it found no Next.js framework evidence. Review the selected profile and proposed files before writing.</p>
        <CommandBlock commands={`ax init --profile nextjs-react
ax init --profile nextjs-react --write
ax doctor`} label="Preview and apply AX adoption" />
        <p>The write creates <code>.ax/project.yaml</code>, context starters and project guidance including Claude Code skills. Doctor reports the declared profile, local evidence, and quality readiness. Read the context starters and replace guesses with facts about the sandbox before giving them to AI.</p>
        <p>In <code>.ax/project.yaml</code>, set <code>commands.test</code> to <code>node --test</code> so it runs directly on Windows and POSIX systems. Set <code>quality.build</code> and <code>quality.security</code> to <code>false</code>. The profile supplies those gates, but the sandbox has no build or dependencies to audit. Leave the test gate enabled and preserve the other fields.</p>
        <CommandBlock commands={`ax validate
ax quality`} label="Validate the declaration and preview the test command" />
        <p>Validation checks the resolved declaration and context paths. In the preview, confirm the test command is <code>node --test</code>. A preview gives readiness only.</p>
      </section>
      <section id="implement">
        <h2>Guide the implementation</h2>
        <p>Add these tests in the Node sandbox. Before the change, the omitted-status case should pass and the two filter cases should fail. That baseline shows the tests can detect the missing behavior.</p>
        <CommandBlock commands={sandboxTestCommands.join('\n')} label="Write and run the exercise tests" />
        <p>Give the prompt to your assistant in this repository. For Claude Code you can use the project’s <code>/ax-task</code> skill with the same request. If you are practicing solo, accept a status argument and filter the rows only when it is supplied.</p>
        <Prompt label="Implementation prompt" value={implementationPrompt} />
      </section>
      <section id="verify">
        <h2>Verify the behavior</h2>
        <CommandBlock commands={`node --test
ax quality
ax quality --execute`} label="Run tests and record the quality gate" />
        <p>Expect all three Node tests to pass. With the generated review and approval gates enabled, AX reports the unit tests as <code>PASSED</code> and leaves those manual gates <code>UNRUN</code>. Expect a final result of <code>INCOMPLETE</code> and exit code 1 even with passing tests. Open the path printed after <code>Recorded:</code> to see what executed, then carry out the human review below. This run covers the current working tree and its Node tests. Database behavior, paging, and a Spring build remain unverified.</p>
      </section>
      <section id="review">
        <h2>Review and stage the diff</h2>
        <CommandBlock commands={`git status --short
git diff --check
git diff -- transactions.js`} label="Inspect the unstaged implementation" />
        <p>Open the new test file directly since ordinary <code>git diff</code> omits untracked files. Ask for a second review pass and inspect each finding yourself.</p>
        <Prompt label="Review prompt" value={reviewPrompt} />
        <CommandBlock commands={`git add -- transactions.js transactions.test.js
git diff --cached --check
git diff --cached
git status --short`} label="Stage and inspect only the task files" />
        <p>The staged diff should contain only the filter and its tests. Keep the local AX setup and generated evidence out of this exercise commit. If you choose to share configuration in a real project, review those files separately before staging them.</p>
        <p><strong>Before committing:</strong> Can you state the request, trace the change from input to result, point to evidence for each case, and name what the tests leave open?</p>
        <p>Next, read <Link className={docsLink} href={links.guide('review')}>Review an AI change</Link> for a fuller review checklist. For extra practice with branch and diff commands, see the <ExternalLink href="https://henheang.site/lab/devops/topics/git">Engineering Lab Git lesson</ExternalLink>. For another review prompt, browse the <ExternalLink href="https://henheang.site/ai-engineering/prompts">Engineering Lab Prompt Library</ExternalLink>.</p>
      </section>
    </DocsPage>
  );
}
