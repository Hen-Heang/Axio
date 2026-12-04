import Link from 'next/link';
import { CommandBlock } from '@ax-harness/reference/components/docs/command-block';
import { DocsPage } from '@ax-harness/reference/components/docs/docs-page';
import { DOCS_NAV, GUIDE_LINKS } from '@/components/docs-nav';
import { primaryAction, textLink } from '@/components/links';
import { INSTALL, PREREQUISITES, docs } from '@/lib/content';
import { pageMetadata } from '@/lib/metadata';

export const metadata = pageMetadata({
  title: 'Getting Started',
  description: 'Install AX Harness, run your first Git workflow, or start Axio locally to work with tasks and prompts.',
  path: '/getting-started/',
});

const STEPS = [
  {
    id: 'open',
    title: 'Open Axio',
    body: (
      <>
        <p>
          <code className="font-mono text-[0.8125rem]">npm run axio</code> rebuilds only what changed, starts Axio on
          <code className="font-mono text-[0.8125rem]"> 127.0.0.1:4317</code> and opens your browser on a link of the form
          <code className="font-mono text-[0.8125rem] break-all"> http://127.0.0.1:4317/unlock?token=…</code>. The link unlocks this run only; every restart makes a new one.
        </p>
        <p>To print the link instead of opening a browser, or to stop Axio:</p>
      </>
    ),
    commands: 'npm run axio -- --no-open',
    commandsLabel: 'Start without opening a browser',
    after: <p>Press Ctrl+C in the terminal to stop it. <code className="font-mono text-[0.8125rem]">AX_WORKBENCH_PORT</code> changes the port.</p>,
  },
  {
    id: 'project',
    title: 'Register a personal project',
    body: (
      <p>
        Go to <strong className="font-medium text-foreground">Projects</strong>, choose <strong className="font-medium text-foreground">Register project</strong> and
        type the absolute path of a repository you work in, such as a personal side project. Registering stores the path; the project page then shows
        stack evidence from known manifest names. Network shares and filesystem roots are refused.
      </p>
    ),
  },
  {
    id: 'task',
    title: 'Capture a task',
    body: (
      <p>
        On <strong className="font-medium text-foreground">Home</strong>, paste the task. The first line becomes its name and the rest its details. Add acceptance
        checks on the task page with <strong className="font-medium text-foreground">Edit task</strong>; each starts unrun.
      </p>
    ),
  },
  {
    id: 'prompt',
    title: 'Choose a prompt',
    body: (
      <p>
        On the task page, pick a template. The one that fits the current phase is suggested — Investigate for a new task. The prompt is filled from the
        task and shown in full before anything is sent; you can edit it. Write your own templates in the <strong className="font-medium text-foreground">Prompt Library</strong>.
      </p>
    ),
  },
  {
    id: 'manual',
    title: 'Use the manual provider',
    body: (
      <p>
        Choose <strong className="font-medium text-foreground">Manual</strong> and <strong className="font-medium text-foreground">Start manual session</strong>. Copy the
        prompt into any assistant you use, then paste its reply with <strong className="font-medium text-foreground">Record reply</strong>. Ask the assistant for the
        structured result and paste that too. Nothing is started for you, and no subscription is needed.
      </p>
    ),
  },
  {
    id: 'claude',
    title: 'Optional: turn on Claude Code',
    body: (
      <>
        <p>
          If Claude Code is installed and signed in with your own account, open <strong className="font-medium text-foreground">Settings</strong>, read the note on terms,
          and choose <strong className="font-medium text-foreground">Turn Claude Code on</strong>. Sessions then run your <code className="font-mono text-[0.8125rem]">claude</code> in the
          project folder in plan mode, with read and search tools only. Each turn starts on your click.
        </p>
        <p>Axio withholds API keys from it, so a session uses your sign-in and never an API account.</p>
      </>
    ),
  },
] as const;

const DATA_HOME = [
  ['Windows', '%LOCALAPPDATA%\\ax-workbench'],
  ['macOS', '~/Library/Application Support/ax-workbench'],
  ['Linux', '$XDG_DATA_HOME/ax-workbench, else ~/.local/share/ax-workbench'],
] as const;

export default function GettingStartedPage() {
  return (
    <DocsPage
      nav={DOCS_NAV}
      current="/getting-started/"
      title="Getting Started with AX Harness"
      summary="AX Harness is an experimental toolkit for AI-assisted development. Use its CLI to set up project context, preview quality gates, and record checks before reviewing a Git change."
      sections={[[ 'prerequisites', 'Prerequisites' ], [ 'cli', 'Install the CLI' ], [ 'install', 'Start Axio' ], ...STEPS.map(step => [step.id, step.title] as const), [ 'data', 'Where records live' ]]}
    >
          <section id="prerequisites" aria-labelledby="prerequisites-title" className="flex scroll-mt-20 flex-col gap-4">
            <h2 id="prerequisites-title" className="text-lg font-semibold tracking-tight">Prerequisites</h2>
            <ul className="grid grid-cols-1 gap-px overflow-hidden rounded-lg border bg-border sm:grid-cols-2">
              {PREREQUISITES.map(item => (
                <li key={item.name} className="flex flex-col gap-1 bg-background p-4">
                  <span className="text-sm font-medium">{item.name}</span>
                  <span className="text-sm text-muted-foreground">{item.note}</span>
                </li>
              ))}
            </ul>
          </section>

          <section id="cli">
            <h2>Install the CLI</h2>
            <p>The Git workflow uses Git, Node.js 24 through 26, npm, and Bash or Git Bash. Run this setup in the AX Harness checkout, starting at <code>npm ci</code> if you already cloned it. Linking requires write access to your npm global prefix.</p>
            <CommandBlock label="Build and link AX Harness" commands={`git clone https://github.com/Hen-Heang/ax-engineering-harness.git
cd ax-engineering-harness
npm ci
npm run build --workspace @ax-harness/cli
npm link --workspace @ax-harness/cli
ax --help`} />
            <p>The npm prepare step builds AX Core. Keep the checkout in place while using the linked CLI. Help lists the commands available in your build.</p>
            <Link href={GUIDE_LINKS.guide('daily-git')} className={primaryAction + ' justify-self-start'}>Run your first Git workflow <span aria-hidden>→</span></Link>
            <p>Adding AX Harness to a repository you already work in? See <Link href={GUIDE_LINKS.guide('adopt')} className={textLink}>Adopt an existing project</Link>.</p>
          </section>

          <section id="install" aria-labelledby="install-title" className="flex scroll-mt-20 flex-col gap-4">
            <h2 id="install-title" className="text-lg font-semibold tracking-tight">Install and start</h2>
            <CommandBlock commands={INSTALL} label="Commands to install and start Axio" />
            <p className="text-sm text-muted-foreground">
              <code className="font-mono text-[0.8125rem]">npm ci</code> installs the exact locked dependencies. The first <code className="font-mono text-[0.8125rem]">npm run axio</code> builds the harness and the application, which takes a minute or two.
            </p>
          </section>

          {STEPS.map((step, index) => (
            <section key={step.id} id={step.id} aria-labelledby={`${step.id}-title`} className="flex scroll-mt-20 flex-col gap-3">
              <h2 id={`${step.id}-title`} className="flex items-baseline gap-3 text-lg font-semibold tracking-tight">
                <span aria-hidden className="font-mono text-xs font-normal text-muted-foreground">{index + 1}</span>
                {step.title}
              </h2>
              <div className="flex max-w-2xl flex-col gap-3 text-sm text-muted-foreground text-pretty">{step.body}</div>
              {'commands' in step ? <CommandBlock commands={step.commands} label={step.commandsLabel} /> : null}
              {'after' in step ? <div className="text-sm text-muted-foreground">{step.after}</div> : null}
            </section>
          ))}

          <section id="data" aria-labelledby="data-title" className="flex scroll-mt-20 flex-col gap-4">
            <h2 id="data-title" className="text-lg font-semibold tracking-tight">Where records live</h2>
            <p className="max-w-2xl text-sm text-muted-foreground text-pretty">
              Outside every repository, so task text is never one <code className="font-mono text-[0.8125rem]">git add</code> away from a commit.
              Set <code className="font-mono text-[0.8125rem]">AX_WORKBENCH_HOME</code> to an absolute path to use another folder — for example, to keep personal and work records apart.
            </p>
            <div tabIndex={0} role="region" aria-label="Default data folders" className="overflow-x-auto rounded-lg border outline-none focus-visible:ring-2 focus-visible:ring-ring">
              <table className="w-full text-left text-sm">
                <thead className="bg-muted text-xs text-muted-foreground"><tr><th scope="col" className="px-4 py-2.5 font-medium">Platform</th><th scope="col" className="px-4 py-2.5 font-medium">Default folder</th></tr></thead>
                <tbody className="divide-y">
                  {DATA_HOME.map(([platform, path]) => (
                    <tr key={platform}><th scope="row" className="px-4 py-2.5 font-medium">{platform}</th><td className="px-4 py-2.5 font-mono text-[0.8125rem] break-all">{path}</td></tr>
                  ))}
                </tbody>
              </table>
            </div>
            <p className="text-sm text-muted-foreground">
              More in the <a href={docs('docs/workbench.md')} className={textLink}>Axio documentation</a>, including the security boundaries and known limitations.
            </p>
          </section>
    </DocsPage>
  );
}
