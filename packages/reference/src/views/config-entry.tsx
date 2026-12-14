// One configuration entry of the engineering reference. Mounted by Axio under
// /engineering and by the static showcase; `base` is the mount point.
import { notFound } from 'next/navigation';
import { ConfigTree } from '../components/console/config-tree';
import { DefinitionSections } from '../components/console/definition-sections';
import { SourceBlock } from '../components/console/source-block';
import { StatusBadge } from '../components/console/status-badge';
import { catalogKinds, entriesOfKind } from '../lib/catalog';
import { detailFor } from '../lib/definitions';

export function ConfigEntryView({ base, kind, id }: { base: string; kind: string; id: string }) {
  const detail = detailFor(kind, id);
  if (!detail) notFound();

  return (
    <div className="flex w-full max-w-6xl flex-col gap-8 px-4 py-6 lg:px-6">
      <div className="grid gap-8 lg:grid-cols-[16rem_minmax(0,1fr)]">
        <div className="lg:border-r lg:pr-4">
          <ConfigTree base={base} activeKind={detail.kind} activeId={detail.id} />
        </div>

        <div className="flex min-w-0 flex-col gap-6">
          <header className="flex flex-col gap-2">
            <p className="font-mono text-xs text-muted-foreground">
              {detail.kind} / {detail.id}
            </p>
            <div className="flex flex-wrap items-center gap-3">
              <h1 className="text-xl font-semibold tracking-tight text-balance">
                {detail.title}
              </h1>
              <StatusBadge status={detail.status} />
            </div>
            <p className="max-w-2xl text-sm text-muted-foreground text-pretty">{detail.summary}</p>
          </header>

          {detail.sections.length > 0 && <DefinitionSections sections={detail.sections} />}

          <SourceBlock source={detail.source} label={`${detail.kind} / ${detail.id}`} />

          <p className="text-xs text-muted-foreground text-pretty">
            Rendered from the loaded definition rather than read from disk, so there is no
            file path for a request to influence.
          </p>
        </div>
      </div>
    </div>
  );
}

/** Title and description for an entry, or undefined when there is no such entry. */
export function configEntryMeta(kind: string, id: string): { title: string; description: string } | undefined {
  const detail = detailFor(kind, id);
  return detail ? { title: detail.title, description: detail.summary } : undefined;
}

/** Every entry the catalog holds, for a static build that must know its pages in advance. */
export function configEntryParams(): { kind: string; id: string }[] {
  return catalogKinds.flatMap(kind => entriesOfKind(kind).map(entry => ({ kind, id: entry.id })));
}
