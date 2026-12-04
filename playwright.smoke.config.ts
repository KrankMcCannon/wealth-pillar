import { defineConfig } from '@playwright/test';
import config from './playwright.config';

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
      testMatch: [
        'dashboard-navigation.spec.ts',
        'transactions.spec.ts',
        'modals.spec.ts',
        'pending-operations.spec.ts',
      ],
      grep: /keeps bottom navigation mounted|creates a transaction and keeps it|updates its own transaction|opens notification import|retains the same pending operation|blocks a different command/,
    },
  ],
});
