import { fileURLToPath } from 'node:url';
import { defineConfig, mergeConfig } from 'vite';
import base from './vite.config.ts';

// The single-file playtest build (scripts/package-playtest.ts). One JS file, one CSS file, and
// the worker inside the JS, so the packager can put everything in one HTML page that opens
// from file:// with no server.
export default mergeConfig(
  base,
  defineConfig({
    publicDir: false,
    resolve: {
      alias: [
        {
          find: /^\.\/simWorker\.ts$/,
          replacement: fileURLToPath(
            new URL('./src/ui/workbench/simWorker.inline.ts', import.meta.url),
          ),
        },
      ],
    },
    build: {
      outDir: 'dist-playtest',
      emptyOutDir: true,
      assetsInlineLimit: Number.MAX_SAFE_INTEGER,
      cssCodeSplit: false,
      // One big chunk is the point of this build.
      chunkSizeWarningLimit: 2048,
      modulePreload: false,
      rolldownOptions: { output: { codeSplitting: false } },
    },
  }),
);
