// The agents view of the engineering reference. Mounted by Axio under /engineering
// and by the static showcase; `base` is the mount point, used for the links it builds.
import { DefinitionList } from '../components/console/definition-list';
import { PageHeader } from '../components/console/page-header';
import { detailsOfKind } from '../lib/definitions';

export function AgentsView({ base }: { base: string }) {
  const agents = detailsOfKind('agent');
  return (
    <div className="flex w-full max-w-4xl flex-col gap-8 px-4 py-6 lg:px-6">
      <PageHeader title="Agents">
        <p>
          An agent is a role with bounded responsibilities, not a running process.
          Defining {agents.length} roles starts nothing, implies no parallel execution,
          and grants no access: the harness has no runner.
        </p>
        <p>
          Ownership is deliberately non-overlapping. The investigator does not plan, the
          planner does not implement, and a reviewer may not edit the code it judges,
          because a reviewer who can quietly fix what it finds stops being a reviewer.
        </p>
      </PageHeader>
      <DefinitionList base={base} details={agents} />
    </div>
  );
}

export const meta = {
  title: 'Agents',
  description: 'Engineering roles, their capabilities, and what each must never do.',
};
