import { defineConfig } from '@playwright/test'

/**
 * E2E гоняют собранное приложение через _electron. Сборка выполняется
 * командой npm run test:e2e до запуска Playwright.
 */
export default defineConfig({
  testDir: './tests/e2e',
  timeout: 60_000,
  expect: { timeout: 10_000 },
  fullyParallel: false,
  workers: 1,
  retries: 0,
  reporter: [['list']],
  use: { trace: 'off' }
})
