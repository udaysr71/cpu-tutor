import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { VitePWA } from 'vite-plugin-pwa';

// Static build only. The base is relative by default, so dist/ opens from any folder or static
// host. The GitHub Pages workflow sets BASE_PATH to the site path (for example /cpu-tutor/), so
// every asset, the manifest and the service worker scope use that path.
// PWA: a web manifest and a service worker that caches the whole
// app and its content, so it installs and runs offline. The app registers the worker itself,
// only when it is served over http(s) (src/main.tsx), so a file:// playtest page is not affected.
export default defineConfig({
  base: process.env.BASE_PATH || './',
  plugins: [
    react(),
    // The single-file playtest page (scripts/package-playtest.ts) has no service worker.
    process.env.CPU_TUTOR_PLAYTEST !== '1' &&
      VitePWA({
        injectRegister: null,
        registerType: 'autoUpdate',
        includeAssets: ['icon.svg'],
        manifest: {
          name: 'CPU Tutor',
          short_name: 'CPU Tutor',
          description: 'Build a working computer from one NAND gate, then program it.',
          start_url: './',
          scope: './',
          display: 'standalone',
          background_color: '#2b2b2b',
          theme_color: '#1e1f22',
          icons: [{ src: 'icon.svg', sizes: 'any', type: 'image/svg+xml', purpose: 'any' }],
        },
        workbox: {
          globPatterns: ['**/*.{js,css,html,svg,woff2,json}'],
          maximumFileSizeToCacheInBytes: 8 * 1024 * 1024,
        },
      }),
  ],
});
