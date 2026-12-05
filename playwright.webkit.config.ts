import { defineConfig, devices } from '@playwright/test';
import config from './playwright.config';

const phone = config.projects!.find(({ name }) => name === 'Mobile Safari')!;
const setup = config.projects!.filter(({ name }) => name === 'setup' || name === 'cleanup');

export default defineConfig({
  ...config,
  fullyParallel: false,
  workers: 1,
  retries: 0,
  reporter: 'line',
  projects: [
    ...setup,
    {
      ...phone,
      name: 'WebKit phone',
      testMatch: [
        'webkit-touch.spec.ts',
        'first-use-ux.spec.ts',
        'transactions.spec.ts',
        'reports.spec.ts',
        'accessibility.spec.ts',
      ],
      grep: /(?:accepts a decimal amount and preserves the draft across touch steps|protects an unsaved transaction and returns focus to the opener|keeps signed amounts indivisible on narrow ledger and Home rows|keeps report bounds on category drill-down and return|checks WCAG A and AA regressions in Home, new transaction and Reports|opens Accounts from the keyboard and restores focus after editing|keeps a main landmark and recovery link on 404 pages)$/,
    },
    {
      ...phone,
      name: 'WebKit tablet',
      use: { ...phone.use, ...devices['iPad Pro 11'] },
      testMatch: 'webkit-touch.spec.ts',
      grep: /keeps report actions reachable with larger text in dark mode$/,
    },
  ],
});
