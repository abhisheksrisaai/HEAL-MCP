import { defineConfig } from '@playwright/test';

export default defineConfig({
  testMatch: ['benchmarks/**/*.spec.ts', 'tests/**/*.spec.ts'],
  use: { browserName: 'chromium', offline: true },
});
