// The architecture view of the engineering reference. Mounted by Axio under /engineering
// and by the static showcase; `base` is the mount point, used for the links it builds.
import { GraphView } from '../components/console/graph-view';
import { architectureGraph } from '../lib/graph';

export function ArchitectureView(_props: { base: string }) {
  return (
    <div className="flex w-full max-w-6xl flex-col gap-8 px-4 py-6 lg:px-6">
      <header className="flex flex-col gap-3">
        <h1 className="text-xl font-semibold tracking-tight text-balance">Architecture</h1>
        <p className="max-w-2xl text-sm text-muted-foreground text-pretty">
          How a request moves through the harness, from a person asking for something to
          a reviewed change and what the harness learns from it. The map is built from
          the architecture definition, whose nodes reference the real roles, procedures
          and capabilities they stand for, so it cannot describe a part the harness does
          not define.
        </p>
        <p className="max-w-2xl text-sm text-muted-foreground text-pretty">
          This is a visualization, not a diagram editor. Nodes cannot be moved,
          connected or deleted. Select a node to see what it is, why it exists, and the
          definition behind it.
        </p>
      </header>

      <GraphView graph={architectureGraph} label="Architecture map of the AX Harness" />
    </div>
  );
}

export const meta = {
  title: 'Architecture',
  description: 'How a request moves through the harness, from a person to a reviewed change.',
};
