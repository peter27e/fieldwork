import { defineConfig, devices } from '@playwright/test';

// FW_PORT lets two Playwright runs (e.g. two git worktrees) work side by side.
const PORT = Number(process.env.FW_PORT ?? 5199);

/**
 * The app needs WebGPU. On a Mac the full Chromium build (channel 'chromium', new headless mode) reaches the real
 * GPU through Metal; the default headless shell finds no adapter there. Elsewhere the tests use Chromium's software
 * adapter, which needs no graphics driver and is slow.
 */
const gpu =
  process.platform === 'darwin'
    ? { channel: 'chromium', args: ['--use-angle=metal', '--enable-gpu', '--ignore-gpu-blocklist'] }
    : { args: ['--enable-unsafe-webgpu', '--use-webgpu-adapter=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] };

export default defineConfig({
  testDir: 'tests',
  testMatch: ['gpu/**/*.spec.ts', 'e2e/**/*.spec.ts'],
  timeout: 120_000,
  fullyParallel: false,
  // Files run side by side (and the tests of a file that asks for it). A page rendering in
  // software was measured at about 3.8 cores, so two fill an 8-core machine; on a real GPU they share that GPU.
  workers: 2,
  reporter: [['list']],
  use: {
    // a button that is not there fails soon, not after the whole time of the test
    actionTimeout: 15_000,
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
        channel: gpu.channel,
        launchOptions: { args: gpu.args },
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
