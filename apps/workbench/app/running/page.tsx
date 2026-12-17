import type { Metadata } from 'next';
import { Denied } from '@/components/denied';
import { PageBody, PageHeader } from '@/components/page';
import { RunningView } from '@/components/running-view';
import { pageAccess } from '@/lib/server/context';

export const dynamic = 'force-dynamic';
export const metadata: Metadata = { title: 'Running' };

/** Services and commands Axio started in this mode. The list itself is read by the client and polls while one runs. */
export default async function RunningPage() {
  const access = await pageAccess();
  if (!access.ok) return <Denied reason={access.reason} />;
  return (
    <>
      <PageHeader current="Running" />
      <PageBody width="wide">
        <RunningView />
      </PageBody>
    </>
  );
}
