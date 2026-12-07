/**
 * Playwright UI tests (e2e/) against the built app, served by `vite preview`.
 * Run `npm run build` first. Locally they use the installed Microsoft Edge (no browser
 * download); in CI they use Playwright's Chromium (`npx playwright install chromium`).
 */
import { defineConfig } from '@playwright/test';

const PORT = 4173;

export default defineConfig({
  testDir: 'e2e',
  fullyParallel: false,
  workers: 1,
  retries: 0,
  reporter: process.env.CI ? 'github' : 'list',
  use: {
    baseURL: `http://127.0.0.1:${PORT}/`,
    trace: 'off',
    viewport: { width: 1280, height: 800 },
    ...(process.env.CI ? {} : { channel: 'msedge' }),
  },
  webServer: {
    command: `npx vite preview --port ${PORT} --strictPort --host 127.0.0.1`,
    url: `http://127.0.0.1:${PORT}/`,
    reuseExistingServer: !process.env.CI,
    timeout: 60_000,
  },
});
