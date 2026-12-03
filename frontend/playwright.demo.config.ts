import { defineConfig } from '@playwright/test';

/**
 * Grabador de clips para el video comercial (no es una suite de pruebas).
 * Ejecutar: npx playwright test -c playwright.demo.config.ts
 * Los videos quedan en test-results-demo/.
 */
export default defineConfig({
  testDir: './e2e-demo',
  outputDir: './test-results-demo',
  timeout: 180_000,
  workers: 1,
  reporter: [['list']],
  use: {
    baseURL: 'http://localhost:5173',
    timezoneId: 'Asia/Dubai',
    locale: 'en-AE',
    viewport: { width: 1280, height: 720 },
    video: 'off',
    colorScheme: 'light',
  },
  webServer: {
    command: 'npm run dev -- --host localhost --port 5173 --strictPort',
    url: 'http://localhost:5173',
    env: { VITE_API_URL: 'http://localhost:5173/api', TZ: 'Asia/Dubai' },
    reuseExistingServer: true,
  },
});
