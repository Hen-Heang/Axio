// Renders public/og.png, the 1200×630 sharing card, from the HTML below. Development
// tool; run it after changing the card: node apps/showcase/scripts/og-image.mjs
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { chromium } from '@playwright/test';

const icon = readFileSync(new URL('../app/icon.svg', import.meta.url), 'utf8').replace('<svg ', '<svg width="72" height="72" ');
const html = `<!doctype html><html><body style="margin:0">
<div style="box-sizing:border-box;width:1200px;height:630px;padding:72px 80px;background:#141518;color:#ededef;
  font-family:Inter,ui-sans-serif,system-ui,-apple-system,'Segoe UI',sans-serif;display:flex;flex-direction:column;justify-content:space-between;
  background-image:linear-gradient(#303136 1px,transparent 1px),linear-gradient(90deg,#303136 1px,transparent 1px);background-size:48px 48px;background-position:-1px -1px">
  <div style="display:flex;align-items:center;gap:20px">${icon}<span style="font-size:44px;font-weight:600;letter-spacing:-0.02em">Axio</span></div>
  <div style="background:#141518;padding:8px 0">
    <div style="font-size:68px;font-weight:600;letter-spacing:-0.03em;line-height:1.08">From requirements<br>to reliable software.</div>
    <div style="margin-top:24px;font-size:28px;color:#a1a1aa">A local-first AI engineering workspace · Experimental</div>
  </div>
  <div style="font-size:22px;color:#a5b4fc;font-family:ui-monospace,'SF Mono',monospace">ax-engineering-harness.henheang.site</div>
</div></body></html>`;

const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 1200, height: 630 } });
await page.setContent(html);
await page.screenshot({ path: fileURLToPath(new URL('../public/og.png', import.meta.url)) });
await browser.close();
