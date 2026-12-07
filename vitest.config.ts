import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    include: ['tests/**/*.test.ts'],
    environment: 'node',
    // The content checks run every reference program on the gate-level CPU.
    testTimeout: 30000,
  },
});
