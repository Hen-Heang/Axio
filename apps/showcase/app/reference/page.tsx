import { OverviewView } from '@ax-harness/reference/views/overview';
import { REFERENCE_BASE } from '@/components/reference-base';
import { pageMetadata } from '@/lib/metadata';

export const metadata = pageMetadata({
  title: 'Engineering reference',
  description: 'The AX Engineering Harness definitions behind Axio, rendered read-only from an allowlisted catalog.',
  path: '/reference/',
});

export default function Page() {
  return <OverviewView base={REFERENCE_BASE} />;
}
