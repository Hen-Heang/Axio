// The skills view of the engineering reference. Mounted by Axio under /engineering
// and by the static showcase; `base` is the mount point, used for the links it builds.
import { DefinitionList } from '../components/console/definition-list';
import { PageHeader } from '../components/console/page-header';
import { detailsOfKind } from '../lib/definitions';

export function SkillsView({ base }: { base: string }) {
  const skills = detailsOfKind('skill');
  return (
    <div className="flex w-full max-w-4xl flex-col gap-8 px-4 py-6 lg:px-6">
      <PageHeader title="Skills">
        <p>
          A skill is a procedure, not a worker. Where an agent answers <em>who owns
          this</em>, a skill answers <em>how it is done</em>: ordered steps, the
          capabilities they need, and how to tell the procedure was actually followed.
        </p>
        <p>
          One role may follow many procedures, and one procedure may be followed by many
          roles. A role that lists a procedure must hold every capability that procedure
          needs, and the registry refuses to load a set of definitions where it does not.
        </p>
      </PageHeader>

      <dl className="grid gap-px overflow-hidden rounded-lg border bg-border sm:grid-cols-2">
        <div className="flex flex-col gap-1 bg-card px-4 py-3">
          <dt className="text-sm font-medium">Agent</dt>
          <dd className="text-sm text-muted-foreground">A role. Holds capabilities and responsibilities.</dd>
        </div>
        <div className="flex flex-col gap-1 bg-card px-4 py-3">
          <dt className="text-sm font-medium">Skill</dt>
          <dd className="text-sm text-muted-foreground">A procedure. Holds steps and verification.</dd>
        </div>
      </dl>

      <DefinitionList base={base} details={skills} />
    </div>
  );
}

export const meta = {
  title: 'Skills',
  description: 'Reusable procedures: their steps, the capabilities they need, and how to verify them.',
};
