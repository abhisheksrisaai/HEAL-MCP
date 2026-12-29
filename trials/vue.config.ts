import { defineConfig } from '@playwright/test';

export default defineConfig({
  testMatch: 'vue.spec.ts', workers: 1, timeout: 120000,
  use: { browserName: 'chromium', offline: true, serviceWorkers: 'block' },
});
