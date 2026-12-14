// The profiles view of the engineering reference. Mounted by Axio under /engineering
// and by the static showcase; `base` is the mount point, used for the links it builds.
import { DefinitionList } from '../components/console/definition-list';
import { PageHeader } from '../components/console/page-header';
import { detailsOfKind } from '../lib/definitions';

export function ProfilesView({ base }: { base: string }) {
  const profiles = detailsOfKind('profile');
  return (
    <div className="flex w-full max-w-4xl flex-col gap-8 px-4 py-6 lg:px-6">
      <PageHeader title="Profiles">
        <p>
          A profile holds the stack assumptions that must not live in the harness core.
          It may supply a command for a gate the project omitted, and it records the
          architecture assumptions a change should preserve.
        </p>
        <p>
          A profile may never enable a gate, relax a permission, or mark an unavailable
          gate as satisfied. What each one supplies, and what it deliberately does not,
          is read from the definition below.
        </p>
      </PageHeader>
      <DefinitionList base={base} details={profiles} />
    </div>
  );
}

export const meta = {
  title: 'Profiles',
  description: 'Stack profiles: what each detects, what it supplies, and what it refuses to assume.',
};
