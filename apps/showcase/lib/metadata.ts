import type { Metadata } from 'next';
import { SITE } from './content';

/** A page's title, description, canonical address and sharing card, from one call. */
export function pageMetadata({ title, description, path }: { title?: string; description: string; path: string }): Metadata {
  const fullTitle = title ? `${title} · Axio` : `Axio — ${SITE.tagline}`;
  return {
    title: title ?? { absolute: fullTitle },
    description,
    alternates: { canonical: path },
    openGraph: {
      type: 'website',
      siteName: 'Axio',
      title: fullTitle,
      description,
      url: path,
      images: [{ url: '/og.png', width: 1200, height: 630, alt: 'Axio — a local-first AI engineering workspace' }],
    },
    twitter: { card: 'summary_large_image', title: fullTitle, description, images: ['/og.png'] },
  };
}
