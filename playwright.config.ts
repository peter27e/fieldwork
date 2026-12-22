import { defineConfig, devices } from '@playwright/test';

// FW_PORT lets two Playwright runs (e.g. two git worktrees) work side by side.
const PORT = Number(process.env.FW_PORT ?? 5199);

export default defineConfig({
  testDir: 'tests',
  testMatch: ['gpu/**/*.spec.ts', 'e2e/**/*.spec.ts'],
  timeout: 120_000,
  fullyParallel: false,
  workers: 1,
  reporter: [['list']],
  use: {
    baseURL: `http://localhost:${PORT}`,
    viewport: { width: 1600, height: 900 },
    deviceScaleFactor: 1,
  },
  projects: [
    {
      name: 'chromium',
      use: {
        ...devices['Desktop Chrome'],
        viewport: { width: 1600, height: 900 },
        launchOptions: { args: ['--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', '--enable-unsafe-webgpu'] },
      },
    },
  ],
  webServer: {
    command: `npx vite --port ${PORT} --strictPort`,
    url: `http://localhost:${PORT}`,
    reuseExistingServer: true,
    timeout: 60_000,
  },
});
