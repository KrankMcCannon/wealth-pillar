import { defineConfig } from '@playwright/test';
import config from './playwright.config';
import { smokeCases } from './scripts/ci/smoke-cases.mjs';

// Reuse real Clerk setup, disposable PostgreSQL, build and cleanup from the full suite.
export default defineConfig({
  ...config,
  fullyParallel: false,
  workers: 1,
  retries: 0,
  failOnFlakyTests: Boolean(process.env.CI),
  reporter: process.env.CI ? [['line'], ['json', { outputFile: 'ci-reports/smoke.json' }]] : 'line',
  // CI prebuilds this with the same test publishable key as the test process.
  // Local runs still use the full clean-and-build command.
  ...(process.env.GITHUB_ACTIONS === 'true' && {
    webServer: {
      ...config.webServer!,
      command: 'pnpm exec next start --hostname localhost --port 3100',
    },
  }),
  projects: [
    ...config.projects!.filter((project) => ['setup', 'cleanup'].includes(project.name!)),
    {
      ...config.projects!.find((project) => project.name === 'chromium')!,
      name: 'smoke',
      testMatch: [...new Set(smokeCases.map(([file]) => file))],
      grep: new RegExp(
        `(?:${smokeCases.map(([, title]) => title.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|')})$`
      ),
    },
  ],
});
