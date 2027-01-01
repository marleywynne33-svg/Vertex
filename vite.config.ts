import { defineConfig, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';
import { VitePWA } from 'vite-plugin-pwa';

// Privacy lock: the browser itself refuses to let the page contact any other website.
const csp =
  "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; " +
  "media-src 'self' blob:; connect-src 'self' blob:; worker-src 'self' blob:; form-action 'none'; base-uri 'none'";

const privacyLock: Plugin = {
  name: 'privacy-lock',
  apply: 'build',
  transformIndexHtml: () => [
    { tag: 'meta', attrs: { 'http-equiv': 'Content-Security-Policy', content: csp }, injectTo: 'head-prepend' },
  ],
};

export default defineConfig({
  base: './',
  plugins: [
    react(),
    privacyLock,
    VitePWA({
      registerType: 'prompt', // never reload by itself in the middle of filming
      includeAssets: ['apple-touch-icon.png'],
      manifest: {
        name: 'VERTEX',
        short_name: 'VERTEX',
        description: 'Personal vertical jump tester',
        start_url: './',
        scope: './',
        display: 'standalone',
        background_color: '#0b0d10',
        theme_color: '#0b0d10',
        icons: [
          { src: 'icon-192.png', sizes: '192x192', type: 'image/png' },
          { src: 'icon-512.png', sizes: '512x512', type: 'image/png', purpose: 'any maskable' },
        ],
      },
      workbox: { globPatterns: ['**/*.{js,css,html,png,svg,webmanifest}'] },
    }),
  ],
});
