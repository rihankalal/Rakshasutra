import { defineConfig } from '@playwright/test'

// Uses the Edge already on Windows, so no browser download is needed.
export default defineConfig({
  testDir: 'e2e',
  timeout: 60000,
  use: { channel: 'msedge', baseURL: 'http://localhost:4173', trace: 'off' },
  webServer: { command: 'npm run build && npx vite preview --port 4173 --strictPort', port: 4173, reuseExistingServer: true },
})
