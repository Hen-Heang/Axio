// The config view of the engineering reference. Mounted by Axio under /engineering
// and by the static showcase; `base` is the mount point, used for the links it builds.
import { ConfigTree } from '../components/console/config-tree';
import { PageHeader } from '../components/console/page-header';
import { catalogSummary } from '../lib/catalog';

export function ConfigView({ base }: { base: string }) {
  return (
    <div className="flex w-full max-w-6xl flex-col gap-8 px-4 py-6 lg:px-6">
      <PageHeader title="Config explorer">
        <p>
          Every definition the harness holds, with the real source behind it.{' '}
          {catalogSummary.total} definitions across {Object.keys(catalogSummary.counts).length} kinds.
        </p>
        <p>
          <strong className="font-medium text-foreground">This tree is not a filesystem.</strong>{' '}
          Every branch is a catalog kind and every leaf a definition the allowlist already
          exposes, so nothing here can name a path on disk or reach a file this reference is
          not allowed to show.
        </p>
      </PageHeader>

      <div className="grid gap-6 lg:grid-cols-[16rem_minmax(0,1fr)]">
        <div className="lg:border-r lg:pr-4">
          <ConfigTree base={base} />
        </div>
        <p className="text-sm text-muted-foreground text-pretty">
          Select a definition to inspect it.
        </p>
      </div>
    </div>
  );
}

export const meta = {
  title: 'Config explorer',
  description: 'Browse every definition this reference is allowed to show, with its real source.',
};
