import { defineConfig, devices } from '@playwright/test';

export default defineConfig({
  testDir: './tests/dashboard',
  use: {
    baseURL: 'http://127.0.0.1:8791',
    launchOptions: { executablePath: process.env.DASHBOARD_CHROMIUM_PATH },
  },
  webServer: {
    command: 'python3 -m http.server 8791 --bind 127.0.0.1',
    url: 'http://127.0.0.1:8791',
  },
  projects: [
    { name: 'desktop', use: { ...devices['Desktop Chrome'], viewport: { width: 1440, height: 900 } } },
    { name: 'mobile', use: { ...devices['Pixel 7'], viewport: { width: 320, height: 800 } } },
  ],
});
