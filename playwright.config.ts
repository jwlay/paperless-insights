import { defineConfig } from '@playwright/test'

export default defineConfig({
  testDir: 'e2e',
  testMatch: '*.e2e.ts',
  fullyParallel: true,
  reporter: 'list',
  outputDir: 'node_modules/.tmp/e2e',
  use: {
    baseURL: 'http://localhost:9123',
    locale: 'en-US',
    launchOptions: { executablePath: process.env.CHROMIUM_PATH },
  },
  webServer: { command: 'node e2e/mock-paperless.mjs', port: 9123, env: { PORT: '9123' } },
})
