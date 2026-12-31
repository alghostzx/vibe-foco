import { defineConfig } from '@playwright/test';
import path from 'node:path';

export default defineConfig({
  testDir: './e2e',
  timeout: 90_000,
  expect: {
    timeout: 15_000,
  },
  fullyParallel: false,
  workers: 1,
  retries: process.env.CI ? 1 : 0,
  reporter: [['list'], ['html', { open: 'never' }]],
  use: {
    baseURL: 'http://127.0.0.1:3100',
    trace: 'on-first-retry',
    screenshot: 'only-on-failure',
  },
  webServer: {
    command: 'node packages/server/dist/index.js',
    url: 'http://127.0.0.1:3100/health',
    reuseExistingServer: !process.env.CI,
    timeout: 30_000,
    env: {
      NODE_ENV: 'test',
      PORT: '3100',
      HOST: '127.0.0.1',
      DATA_DIR: path.resolve(process.cwd(), 'test-results/e2e-data'),
      IMAGES_DIR: path.resolve(process.cwd(), 'data/images'),
      CLIENT_DIST_DIR: path.resolve(process.cwd(), 'packages/client/dist'),
      COUNTDOWN_MS: '600',
      GRACE_TIME_MS: '1200',
      ADMIN_PASSWORD: '',
    },
  },
});
