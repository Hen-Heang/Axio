// The policies view of the engineering reference. Mounted by Axio under /engineering
// and by the static showcase; `base` is the mount point, used for the links it builds.
import { CapabilityMatrix } from '../components/console/capability-matrix';
import { DeliveryWorkflows } from '../components/console/delivery-workflows';
import { PageHeader } from '../components/console/page-header';
import { SourceBlock } from '../components/console/source-block';
import { capabilities, catalog, enforcement } from '../lib/catalog';

export function PoliciesView(_props: { base: string }) {
  const roles = catalog.agent.map(agent => ({ id: agent.id, title: agent.title }));
  const denied = capabilities.filter(row => row.capability.deniedToAllAgents);
  const approval = capabilities.filter(row => row.capability.humanApproval);
  const editors = capabilities.find(row => row.capability.id === 'edit_worktree')?.agents ?? [];
  const policy = catalog.policy[0];
  const enforcedCount = enforcement.filter(row => row.enforcedBy.length > 0).length;

  return (
    <div className="flex w-full max-w-5xl flex-col gap-8 px-4 py-6 lg:px-6">
      <PageHeader title="Policies">
        <p>
          AX engineering is about controlled capability, not maximum autonomy. Reads are
          broad, writes are narrow and reviewed, and the highest-impact actions belong to
          people. {editors.length} of {roles.length} roles may change a file.
        </p>
        <p>
          <strong className="font-medium text-foreground">
            {enforcedCount} of {enforcement.length} capabilities are checked by an AX command.
          </strong>{' '}
          The quality executor checks <code className="font-mono text-xs">run_tests</code>;{' '}
          <code className="font-mono text-xs">ax git</code>, <code className="font-mono text-xs">ax pr</code>,{' '}
          <code className="font-mono text-xs">ax ci</code> and <code className="font-mono text-xs">ax deploy</code>{' '}
          check the delivery capabilities before touching git, GitHub, or a provider. The rest
          are declarations. Nothing here constrains a tool used outside AX: git or gh typed
          into a shell is unaffected, so this is a boundary only for work that goes through AX.
        </p>
      </PageHeader>

      <section className="flex min-w-0 flex-col gap-3" aria-labelledby="delivery">
        <h2 id="delivery" className="text-sm font-semibold tracking-tight">Delivery workflows</h2>
        <DeliveryWorkflows rows={enforcement} />
      </section>

      <section className="flex min-w-0 flex-col gap-3" aria-labelledby="matrix">
        <h2 id="matrix" className="text-sm font-semibold tracking-tight">Capability matrix</h2>
        <CapabilityMatrix rows={capabilities} roles={roles} />
      </section>

      <section className="grid gap-4 sm:grid-cols-2" aria-label="Denials and approvals">
        <div className="flex flex-col gap-2 rounded-lg border border-dashed px-4 py-4">
          <h2 className="text-sm font-semibold tracking-tight">Denied to every role</h2>
          <ul className="flex flex-col gap-1.5 text-sm text-muted-foreground">
            {denied.map(row => (
              <li key={row.capability.id} className="text-pretty">
                <code className="font-mono text-xs text-foreground">{row.capability.id}</code>
                {' — '}
                {row.capability.description}
              </li>
            ))}
          </ul>
          <p className="text-sm text-muted-foreground text-pretty">
            These use the same identifiers as the five permissions a project declaration
            forces to false, and a test asserts the two sets stay identical.
          </p>
        </div>
        <div className="flex flex-col gap-2 rounded-lg border px-4 py-4">
          <h2 className="text-sm font-semibold tracking-tight">Requires human approval</h2>
          <ul className="flex flex-col gap-1.5 text-sm text-muted-foreground">
            {approval.map(row => (
              <li key={row.capability.id} className="text-pretty">
                <code className="font-mono text-xs text-foreground">{row.capability.id}</code>
                {' — '}
                {row.capability.description}
              </li>
            ))}
          </ul>
          <p className="text-sm text-muted-foreground text-pretty">
            Approval is a property of the capability, not a per-role exception, and it
            cannot unlock anything the policy denies outright.
          </p>
        </div>
      </section>

      {policy !== undefined && <SourceBlock source={policy.source} label="policy / default" />}
    </div>
  );
}

export const meta = {
  title: 'Policies',
  description: 'The capability matrix: controlled capability rather than maximum autonomy.',
};
