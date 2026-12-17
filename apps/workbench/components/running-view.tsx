'use client';

import Link from 'next/link';
import { EmptyState, ErrorState, LoadingState, PageTitle } from '@/components/page';
import { isLive } from '@/lib/services-view';
import { RunningList } from './running-list';
import { useServices } from './use-services';

export function RunningView() {
  const { services, error } = useServices();
  const live = services?.filter(service => isLive(service.state)) ?? [];
  const ended = services?.filter(service => !isLive(service.state)) ?? [];
  return (
    <div className="grid gap-6">
      <PageTitle description="Services and commands Axio started for your projects. Axio stops only these; everything here ends when Axio stops.">Running</PageTitle>
      {error ? <ErrorState>{error}</ErrorState> : null}
      {services === null && !error ? <LoadingState /> : null}
      {services !== null ? (
        <RunningList
          services={live}
          empty={(
            <EmptyState title="Nothing is running.">
              Open a project and choose <span className="font-medium text-foreground">Run</span>. Axio shows the exact command and asks once before it runs.{' '}
              <Link href="/projects" className="underline underline-offset-4">Projects</Link>
            </EmptyState>
          )}
        />
      ) : null}
      {ended.length > 0 ? (
        <section aria-labelledby="ended-heading" className="grid gap-1">
          <h2 id="ended-heading" className="text-section-title">Recently ended</h2>
          <RunningList services={ended} />
        </section>
      ) : null}
    </div>
  );
}
