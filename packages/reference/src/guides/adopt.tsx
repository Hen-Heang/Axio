import Link from 'next/link';
import { CommandBlock } from '../components/docs/command-block';
import { DocsPage, ExternalLink, docsLink } from '../components/docs/docs-page';
import type { GuideProps } from '../lib/guides';

const outline = [
  ['before', 'Before you adopt'],
  ['preview', 'Preview the adoption'],
  ['write', 'Write the files'],
  ['check', 'Check the declaration'],
  ['context', 'Fill in the context'],
  ['troubleshooting', 'Troubleshooting'],
] as const;

export const meta = {
  title: 'Adopt an existing project',
  description: 'Add AX Harness to a repository you already work in: preview, write the missing files, validate, and fill in the project context.'
};

const WRITTEN = [
  ['.ax/project.yaml', 'The declaration: project, profile, commands, quality gates and permissions.'],
  ['.ax/context/*.md', 'Starter context documents for the areas discovery found, or questions where it found nothing.'],
  ['.ax/.gitignore', 'Keeps recorded runs out of the project history.'],
  ['AGENTS.md', 'Vendor-neutral repository instructions.'],
  ['.claude/', 'A Claude Code workspace: rules, roles, conservative settings and the /ax-* skills such as /ax-task.'],
] as const;

const TROUBLE = [
  ['“No build manifest was found at this root”', 'Run init at the root that holds the manifest, such as package.json.'],
  ['“Choose one with --profile (candidates: …)”', 'Discovery found a manifest but nothing that picks one profile. Choose from the candidates it lists with --profile.'],
  ['The directory name cannot be used as a project name', 'Pass --name with a usable name.'],
  ['Older /dev-plan or /verify commands in .claude/', 'Run ax migrate to preview the rename to /ax-* commands, then ax migrate --write.'],
] as const;

const cell = 'px-4 py-2.5 align-top';

/** The "adopt" guide. Every link is built from the app's GuideLinks. */
export function AdoptGuide({ links, nav }: GuideProps) {
  return (
    <DocsPage
      nav={nav} current={links.guide('adopt')}
      title="Adopt an existing project"
      summary="Add AX Harness to a repository you already work in. Every step previews first, and an existing file is never replaced."
      sections={outline}
    >
      <section id="before">
        <h2>Before you adopt</h2>
        <p>Link the CLI as described in <Link className={docsLink} href={links.install}>Getting Started</Link>. Then run every command on this page in the project you are adopting, not in the AX Harness checkout.</p>
        <p>Start on a branch with a clean working tree, so the adoption files arrive as one reviewable change. If you would rather practice first, use the disposable repository from the <Link className={docsLink} href={links.guide('daily-git')}>daily Git workflow</Link>.</p>
        <CommandBlock label="Start a branch for the adoption" commands={`git status --short --branch
git switch -c chore/adopt-ax-harness`} />
      </section>

      <section id="preview">
        <h2>Preview the adoption</h2>
        <CommandBlock label="Preview without writing" commands="ax init" />
        <p>The preview reports the detected manifest, the selected profile or the candidates, a project inventory, and the files it would create. It opens only known manifest and configuration names, never source files, and runs no project command. Environment and credential files are excluded from discovery.</p>
        <p>If detection cannot choose a profile, the preview says why and exits with 1. Choose one explicitly:</p>
        <CommandBlock label="Preview with an explicit profile" commands="ax init --profile <id>" />
        <p>The <Link className={docsLink} href={links.reference('/profiles')}>profiles reference</Link> describes each profile and what it assumes.</p>
      </section>

      <section id="write">
        <h2>Write the files</h2>
        <CommandBlock label="Create the proposed files" commands={`ax init --write
git status --short`} />
        <p>Repeat any flags you used in the preview. Only missing files are created; a file that already exists is reported and left alone. The main ones:</p>
        <dl className="grid gap-3">
          {WRITTEN.map(([file, text]) => (<div key={file}><dt><code>{file}</code></dt><dd>{text}</dd></div>))}
        </dl>
      </section>

      <section id="check">
        <h2>Check the declaration</h2>
        <CommandBlock label="Inspect, validate and preview the gates" commands={`ax doctor
ax validate
ax quality`} />
        <ul>
          <li><code>ax doctor</code> compares what is declared with what exists on disk: context documents, the detected build system, each quality gate’s readiness, and delivery readiness such as Git and GitHub. It executes no project command.</li>
          <li><code>ax validate</code> checks the declaration, resolves the profile and checks context references. It lists each command and whether it came from the project or the profile.</li>
          <li><code>ax quality</code> previews the pipeline. Every gate stays unrun, so <code>Pipeline passed: false</code> is expected here. <code>ax quality --execute</code> runs the executable gates when you are ready.</li>
        </ul>
        <p>Edit <code>.ax/project.yaml</code> where a command or gate is wrong for your project, then validate again.</p>
      </section>

      <section id="context">
        <h2>Fill in the context</h2>
        <p>The documents under <code>.ax/context/</code> are starters. Where discovery found nothing they say so and ask questions. Answer with facts you have checked in the repository, and write <code>unknown</code> rather than guessing: an assistant will treat these files as background for every task.</p>
        <p>Then try one small task. The <Link className={docsLink} href={links.guide('task-brief')}>task brief</Link> page shows how to state it, and in Claude Code the generated <code>/ax-task</code> skill runs the plan, implement, verify, review and handoff cycle. Delivery stays a separate step you choose.</p>
      </section>

      <section id="troubleshooting">
        <h2>Troubleshooting</h2>
        <div tabIndex={0} role="region" aria-label="Common adoption problems" className="overflow-x-auto rounded-lg border outline-none focus-visible:ring-2 focus-visible:ring-ring">
          <table className="w-full text-left text-sm">
            <thead className="bg-muted text-xs text-muted-foreground"><tr><th scope="col" className={cell}>What you see</th><th scope="col" className={cell}>What to do</th></tr></thead>
            <tbody className="divide-y">{TROUBLE.map(([seen, fix]) => (<tr key={seen}><th scope="row" className={cell + ' font-medium'}>{seen}</th><td className={cell}>{fix}</td></tr>))}</tbody>
          </table>
        </div>
        <p>Every command has its own help, such as <code>ax init --help</code>. The full list is on <Link className={docsLink} href={links.guide('commands')}>CLI commands</Link>.</p>
      </section>
    </DocsPage>
  );
}
