import { defineConfig } from '@playwright/test'
import { existsSync } from 'node:fs'

const chrome =
  process.env.PIXELTRACE_CHROMIUM !== '1' &&
  process.platform === 'win32' &&
  existsSync('C:/Program Files/Google/Chrome/Application/chrome.exe')
export default defineConfig({
  testDir: 'tests',
  workers: 1,
  timeout: 30000,
  use: {
    channel: chrome ? 'chrome' : undefined,
    viewport: { width: 1440, height: 960 },
    colorScheme: 'dark',
    trace: 'retain-on-failure',
  },
})
