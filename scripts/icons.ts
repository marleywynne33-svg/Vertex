// Draws the app icon and saves it in the sizes iPhones need.
import { chromium } from 'playwright-core';
const b = await chromium.launch({ channel: 'msedge' });
for (const [file, size] of [['icon-512.png', 512], ['icon-192.png', 192], ['apple-touch-icon.png', 180]] as const) {
  const p = await b.newPage({ viewport: { width: size, height: size } });
  await p.setContent(`<body style="margin:0"><svg width="${size}" height="${size}" viewBox="0 0 100 100" style="display:block"><rect width="100" height="100" fill="#0b0d10"/><path d="M24 62 50 30 76 62" fill="none" stroke="#c6f432" stroke-width="11"/><path d="M26 77H74" stroke="#f4f6f8" stroke-width="6"/></svg>`);
  await p.screenshot({ path: `public/${file}` });
}
await b.close();
