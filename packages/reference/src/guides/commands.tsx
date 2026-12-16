import Link from 'next/link';
import { DocsPage, ExternalLink, docsLink } from '../components/docs/docs-page';
import type { GuideProps } from '../lib/guides';

const outline = [['adoption', 'Adoption'], ['verification', 'Verification'], ['delivery', 'Policy and delivery'], ['claude', 'Claude Code skills']] as const;

export const meta = { title: 'CLI commands', description: 'What AX Harness commands do during project adoption and verification.'
};

/** The "commands" guide. Every link is built from the app's GuideLinks. */
export function CommandsGuide({ links, nav }: GuideProps) {
  return (
    <DocsPage nav={nav} current={links.guide('commands')} title="CLI commands" summary="Run these commands in the project that uses AX Harness after linking the CLI from source." sections={outline}>
      <section id="adoption">
        <h2>Adoption</h2>
        <dl>
          <dt><code>ax --help</code></dt><dd>Lists terminal commands. Use <code>ax init --help</code> for command-specific options.</dd>
          <dt><code>ax init [directory]</code></dt><dd>Previews profile selection and proposed files. The current directory is the default. Use <code>--profile</code> followed by a profile ID to select it explicitly.</dd>
          <dt><code>ax init --write</code></dt><dd>Creates proposed missing files, including the declaration, context starters and project Claude skills. Existing files are preserved.</dd>
          <dt><code>ax doctor</code></dt><dd>Reports declarations, local evidence and gate readiness.</dd>
          <dt><code>ax validate</code></dt><dd>Checks the declaration, resolved profile and context references.</dd>
          <dt><code>ax migrate</code></dt><dd>Previews renaming an older Claude workspace’s commands, such as <code>/dev-plan</code> and <code>/verify</code>, onto the <code>/ax-*</code> names. <code>ax migrate --write</code> applies it. An edited skill is preserved and reported for you to migrate by hand.</dd>
        </dl>
      </section>
      <section id="verification">
        <h2>Verification</h2>
        <dl>
          <dt><code>ax quality</code></dt><dd>Prints gate readiness, command sources, and initial outcomes. Ready gates remain unrun in a preview.</dd>
          <dt><code>ax quality --execute</code></dt><dd>Runs executable declared gates as the human CLI actor. Check each gate’s outcome, the final result and the <code>Recorded:</code> path under <code>.ax/runs/</code>. Manual gates can remain unrun. A dirty-tree run cannot verify the commit it was based on.</dd>
        </dl>
        <p><code>doctor</code>, <code>validate</code> and <code>quality</code> accept a declaration path and default to <code>.ax/project.yaml</code>. See the <ExternalLink href="https://github.com/Hen-Heang/ax-engineering-harness#every-command">repository command reference</ExternalLink> for the full CLI.</p>
      </section>
      <section id="delivery">
        <h2>Policy and delivery</h2>
        <p>These commands preview by default. Nothing is committed, pushed, proposed or deployed unless you add <code>--execute</code> with the plan identifier the preview printed.</p>
        <dl>
          <dt><code>ax policy</code></dt><dd>Prints the capability matrix and says which rows are enforced and which are declarations only.</dd>
          <dt><code>ax git</code></dt><dd>Plans a branch, a commit of the files you name with <code>--file</code>, and a push of that branch. Directories, secret and key files are refused.</dd>
          <dt><code>ax pr</code></dt><dd>Plans a pull request for a pushed branch. Creating it needs <code>--execute</code>, <code>--plan</code> and <code>--approved-by</code>.</dd>
          <dt><code>ax ci</code></dt><dd>Reports CI checks for one exact commit through the GitHub CLI. It exits 0 only when CI passed; pending or absent CI is never reported as passed.</dd>
          <dt><code>ax deploy</code></dt><dd>Lists declared targets, or plans a deployment to one. Staging needs approval, and production is denied.</dd>
        </dl>
        <p>The <Link className={docsLink} href={links.guide('daily-git')}>daily workflow</Link> stages and inspects with plain Git, so you can see each step. Run <code>ax &lt;command&gt; --help</code> for every option.</p>
      </section>
      <section id="claude">
        <h2>Claude Code skills</h2>
        <p><code>ax claude-skill</code> previews a global install. <code>ax claude-skill --write</code> installs <code>/ax-init</code> into your Claude Code configuration. Invoke <code>/ax-init</code> inside Claude Code in the project you want to adopt.</p>
        <p><code>ax init --write</code> generates <code>.claude/skills/ax-task/SKILL.md</code>. In Claude Code opened in that project, invoke <code>/ax-task</code> with your task description to follow its plan, develop, verify, review, and handoff procedure. Delivery is a separate step. The <Link className={docsLink} href={links.guide('daily-git')}>daily workflow</Link> also gives you plain prompts for other assistants.</p>
      </section>
    </DocsPage>
  );
}
