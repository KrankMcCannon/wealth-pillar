import { defineConfig, devices } from '@playwright/test';
import base from './playwright.config';
import { authFile, e2eBaseURL, requireE2EEnvironment } from './tests/e2e-environment';

// Validate before starting the Next.js build; setup also verifies its disposable fixture.
if (!process.argv.includes('--list')) {
  try {
    requireE2EEnvironment();
  } catch {
    // Invalid URL errors can include the supplied connection string.
    throw new Error(
      'Browser baseline needs disposable loopback PostgreSQL and a Clerk development fixture (see tests/README.md).'
    );
  }
}

export default defineConfig({
  ...base,
  fullyParallel: false,
  workers: 1,
  retries: 0,
  reporter: process.argv.includes('--list') ? 'line' : './tests/performance/safe-reporter.ts',
  outputDir: 'output/playwright/baseline',
  webServer: {
    ...base.webServer!,
    stdout: 'ignore',
    stderr: 'ignore',
    // Readiness still consumes stdout internally; it is not sent to CI.
    // In CI, measure the exact build already checked by the preview smoke.
    ...(process.env.GITHUB_ACTIONS === 'true' && {
      command: 'pnpm exec next start --hostname localhost --port 3100',
    }),
  },
  use: {
    baseURL: e2eBaseURL,
    trace: 'off',
    video: 'off',
    screenshot: 'off',
  },
  projects: [
    ...base.projects!.filter(({ name }) => name === 'setup' || name === 'cleanup'),
    {
      name: 'performance',
      testMatch: '**/performance/*.performance.ts',
      dependencies: ['setup'],
      use: { ...devices['Pixel 5'], storageState: authFile },
    },
  ],
});
