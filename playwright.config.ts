import { defineConfig, devices } from '@playwright/test';

// FW_PORT lets two Playwright runs (e.g. two git worktrees) work side by side.
const PORT = Number(process.env.FW_PORT ?? 5199);

export default defineConfig({
  testDir: 'tests',
  testMatch: ['gpu/**/*.spec.ts', 'e2e/**/*.spec.ts'],
  timeout: 120_000,
  fullyParallel: false,
  // Files run side by side (and the tests of a file that asks for it). One headless page, rendering in
  // software, was measured at about 3.8 cores, so two fill an 8-core machine; more only slows each down.
  workers: 2,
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
