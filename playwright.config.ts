import { defineConfig, devices } from '@playwright/test';

export default defineConfig({
  testDir: './tests/e2e',
  workers: 1,
  timeout: 30_000,
  expect: { timeout: 8_000 },
  reporter: [['list'], ['html', { open: 'never' }]],
  use: {
    baseURL: process.env.OPSHUB_URL ?? 'http://localhost:8090',
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
  },
  projects: [
    { name: 'chromium-desktop', use: { ...devices['Desktop Chrome'], viewport: { width: 1440, height: 900 } } },
    {
      name: process.env.PW_EDGE === '1' ? 'edge-mobile' : 'firefox-mobile',
      use: { ...devices[process.env.PW_EDGE === '1' ? 'Desktop Edge' : 'Desktop Firefox'],
        channel: process.env.PW_EDGE === '1' ? 'msedge' : undefined,
        viewport: { width: 390, height: 844 }, hasTouch: true },
    },
  ],
});
