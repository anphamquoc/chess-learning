import { existsSync } from 'node:fs'
import { defineConfig } from '@playwright/test'

const baseURL = 'http://127.0.0.1:4173'
const systemChromePaths = [
  'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
  'C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe',
]
const hasSystemChrome = !process.env.CI && systemChromePaths.some((p) => existsSync(p))

export default defineConfig({
  testDir: './e2e',
  use: {
    baseURL,
    browserName: 'chromium',
    ...(hasSystemChrome ? { channel: 'chrome' } : {}),
  },
  webServer: {
    command: 'npm run build && npm run preview -- --host 127.0.0.1 --port 4173 --strictPort',
    url: baseURL,
    timeout: 120_000,
    reuseExistingServer: !process.env.CI,
  },
})
