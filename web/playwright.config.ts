import { defineConfig, devices } from '@playwright/test';

export default defineConfig({
    testDir: './e2e',
    use: {
        ...devices['Desktop Chrome'],
        viewport: { width: 1440, height: 1200 },
        baseURL: process.env.PLANNER_URL || 'http://127.0.0.1:4173',
    },
    webServer: process.env.PLANNER_URL
        ? undefined
        : {
              command: 'pnpm preview --host 127.0.0.1 --port 4173 --strictPort',
              url: 'http://127.0.0.1:4173/ridewing.js',
          },
});
