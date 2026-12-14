import type { Metadata, Viewport } from 'next';
import type { CSSProperties, ReactNode } from 'react';
import { SiteFooter } from '@/components/site-footer';
import { SiteHeader } from '@/components/site-header';
import { THEME_SCRIPT } from '@/components/theme-script';
import { SITE } from '@/lib/content';
import { pageMetadata } from '@/lib/metadata';
import './globals.css';

export const metadata: Metadata = {
  metadataBase: new URL(SITE.url),
  ...pageMetadata({ description: SITE.description, path: '/' }),
  title: { default: `Axio — ${SITE.tagline}`, template: '%s · Axio' },
  applicationName: 'Axio',
  authors: [{ name: 'Hen Heang', url: SITE.repository }],
};

export const viewport: Viewport = {
  themeColor: [
    { media: '(prefers-color-scheme: light)', color: '#ffffff' },
    { media: '(prefers-color-scheme: dark)', color: '#141518' },
  ],
};

/* System fonts only, so the page renders without fetching anything. */
const fonts = {
  '--font-sans': 'Inter, "Inter Variable", ui-sans-serif, system-ui, -apple-system, "Segoe UI", "Malgun Gothic", "Apple SD Gothic Neo", sans-serif',
  '--font-mono': 'ui-monospace, "Cascadia Code", "JetBrains Mono", "SF Mono", Consolas, "D2Coding", monospace',
} as CSSProperties;

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en" className="font-sans" style={fonts} suppressHydrationWarning>
      <head>
        {/* The stored theme, or the system's, applied before first paint so nothing flashes. */}
        <script dangerouslySetInnerHTML={{ __html: THEME_SCRIPT }} />
      </head>
      <body className="flex min-h-dvh flex-col bg-background text-foreground antialiased">
        <a href="#main" className="sr-only focus:not-sr-only focus:fixed focus:top-2 focus:left-2 focus:z-50 focus:rounded-md focus:bg-background focus:px-3 focus:py-2 focus:ring-2 focus:ring-ring">
          Skip to content
        </a>
        <SiteHeader />
        <main id="main" tabIndex={-1} className="flex-1 outline-none">{children}</main>
        <SiteFooter />
      </body>
    </html>
  );
}
