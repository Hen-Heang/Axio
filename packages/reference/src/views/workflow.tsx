// The workflow view of the engineering reference. Mounted by Axio under /engineering
// and by the static showcase; `base` is the mount point, used for the links it builds.
import { GraphView } from '../components/console/graph-view';
import { workflowGraph } from '../lib/graph';

export function WorkflowView(_props: { base: string }) {
  return (
    <div className="flex w-full max-w-6xl flex-col gap-8 px-4 py-6 lg:px-6">
      <header className="flex flex-col gap-3">
        <h1 className="text-xl font-semibold tracking-tight text-balance">Workflow</h1>
        <p className="max-w-2xl text-sm text-muted-foreground text-pretty">
          The lifecycle a task moves through. Every state and every transition shown
          here is read from the lifecycle definition, including the dashed failure paths
          that return work to the state which can actually fix it.
        </p>
        <p className="max-w-2xl text-sm text-muted-foreground text-pretty">
          Nothing advances a state. No runner exists, so this shows which transitions
          are permitted rather than where any task currently is. A failure path counts
          as a retry and is bounded by the project&rsquo;s declared retry limit.
        </p>
      </header>

      <GraphView graph={workflowGraph} label="Engineering lifecycle states and transitions" />
    </div>
  );
}

export const meta = {
  title: 'Workflow',
  description: 'The engineering lifecycle, its permitted transitions, and its failure paths.',
};
