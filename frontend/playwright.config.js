import { defineConfig } from '@playwright/test'

// Uses the Edge already on Windows, so no browser download is needed. Elsewhere, set
// PW_CHANNEL=chromium after `npx playwright install chromium`.
export default defineConfig({
  testDir: 'e2e',
  reporter: process.env.CI ? [['github'], ['line']] : 'list', // on GitHub, name each failure on the run page
  timeout: 60000,
  use: { channel: process.env.PW_CHANNEL || 'msedge', baseURL: 'http://localhost:4173', trace: 'off' },
  webServer: { command: 'npm run build && npx vite preview --port 4173 --strictPort', port: 4173, reuseExistingServer: true },
})
