import { Lock } from 'lucide-react';

export function Denied({ reason }: { reason: string }) {
  return (
    <section className="grid grid-cols-1 max-w-prose gap-2 px-4 py-10 lg:px-6">
      <Lock className="size-5 text-muted-foreground" aria-hidden />
      <h1 className="text-lg font-semibold">Axio is locked</h1>
      <p className="text-sm text-muted-foreground">{reason}</p>
    </section>
  );
}
