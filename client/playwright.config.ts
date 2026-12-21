import { defineConfig } from '@playwright/test';

// Runs against the real app and database. By default it starts the API and the client
// itself (or reuses them if they are already running). To test a deployed site instead:
//   E2E_BASE_URL=https://your-site.vercel.app npm run test:e2e
export default defineConfig({
  testDir: './e2e',
  timeout: 90_000,
  expect: { timeout: 10_000 },
  fullyParallel: false,
  retries: 0,
  reporter: [['list'], ['html', { open: 'never' }]],
  use: {
    baseURL: process.env.E2E_BASE_URL ?? 'http://localhost:5173',
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
  },
  webServer: process.env.E2E_BASE_URL
    ? undefined
    : [
        { command: 'npm run dev:server', cwd: '..', url: 'http://localhost:4000/api/health', reuseExistingServer: true, timeout: 60_000 },
        { command: 'npm run dev', url: 'http://localhost:5173', reuseExistingServer: true, timeout: 60_000 },
      ],
});
