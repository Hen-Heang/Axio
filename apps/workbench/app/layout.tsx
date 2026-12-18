import type { Metadata } from 'next';
import type { CSSProperties, ReactNode } from 'react';
import { AppShell } from '@/components/shell/app-shell';
import { ModeProvider } from '@/components/shell/mode-switch';
import { pageMode } from '@/lib/server/work/mode';
import { PRE_PAINT } from '@/components/shell/pre-paint';
import { DEFAULT_LOCALE, LOCALE_INFO } from '@/lib/i18n';
import './globals.css';

export const metadata: Metadata = {
  title: { default: 'Axio', template: '%s · Axio' },
  description: 'Your local AI engineering workspace, powered by AX Engineering Harness.',
  robots: { index: false, follow: false },
};

/*
 * Local fonts only: the workbench is local and should build and render without
 * reaching any network. Geist (else Inter) is used when installed, then each platform's own
 * UI face, named before the generic ones: on some Windows locales `system-ui`
 * resolves to a face whose Latin letters are cramped, so Segoe UI must come first.
 * Korean text falls back to Pretendard or Noto Sans KR when installed, else the
 * platform's Korean face (Malgun Gothic, Apple SD Gothic Neo); Khmer to Noto Sans Khmer
 * or Khmer UI. Code uses JetBrains Mono when it is installed, then the platform's monospace.
 */
const fonts = {
  '--font-sans': 'Geist, "Geist Sans", Inter, "Inter Variable", "Segoe UI Variable Text", "Segoe UI", -apple-system, BlinkMacSystemFont, "Helvetica Neue", "Noto Sans", Roboto, Ubuntu, Pretendard, "Noto Sans KR", "Malgun Gothic", "Apple SD Gothic Neo", "Noto Sans Khmer", "Khmer UI", ui-sans-serif, system-ui, sans-serif',
  '--font-mono': '"JetBrains Mono", "Cascadia Code", "Cascadia Mono", "SF Mono", Menlo, Consolas, ui-monospace, monospace',
} as CSSProperties;

export default async function RootLayout({ children }: { children: ReactNode }) {
  const mode = await pageMode();
  return (
    <html lang={LOCALE_INFO[DEFAULT_LOCALE].tag} className="font-sans" style={fonts} suppressHydrationWarning>
      <head>
        <script dangerouslySetInnerHTML={{ __html: PRE_PAINT }} />
      </head>
      <body className="min-h-dvh bg-background text-foreground antialiased">
        <ModeProvider mode={mode}><AppShell>{children}</AppShell></ModeProvider>
      </body>
    </html>
  );
}
