import Link from 'next/link';
import { Info } from 'lucide-react';
import { Walkthrough } from '@/components/demo/walkthrough';
import { PageIntro } from '@/components/section';
import { textLink } from '@/components/links';
import { pageMetadata } from '@/lib/metadata';

export const metadata = pageMetadata({
  title: 'Interactive demo',
  description: 'Walk through one synthetic task in Axio: choose a project and a template, preview the prompt, read an example reply and plan, and choose acceptance checks. No live AI calls.',
  path: '/demo/',
});

export default function DemoPage() {
  return (
    <>
      <PageIntro eyebrow="Demo" title="Walk through one task">
        <p>
          Follow a task in a synthetic Spring Boot project from requirement to agreed acceptance checks, the way Axio handles it.
          Move between steps freely, change the template to see the prompt change, and reset at any time. To see the real
          application, look at the <Link href="/features/" className={textLink}>screenshots</Link> or <Link href="/getting-started/" className={textLink}>run it yourself</Link>.
        </p>
      </PageIntro>
      <div className="mx-auto flex max-w-6xl flex-col gap-6 px-4 pb-16 lg:px-6">
        <p className="flex items-start gap-2 rounded-lg border border-primary/40 bg-accent/40 px-4 py-3 text-sm">
          <Info className="mt-0.5 size-4 shrink-0 text-primary" aria-hidden />
          <span><strong className="font-medium">Interactive demonstration — synthetic data.</strong> No live AI calls or code execution. Nothing you choose here leaves this page or is stored.</span>
        </p>
        <Walkthrough />
      </div>
    </>
  );
}
