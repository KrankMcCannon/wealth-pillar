import { render, screen, within } from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import { expect, it, vi } from 'vitest';
import messages from '../../../../messages/it.json';
import { ReportSpendingChanges } from './report-spending-changes';

vi.mock('@/i18n/routing', () => ({
  Link: ({
    href,
    children,
    'aria-label': label,
  }: {
    href: string;
    children: React.ReactNode;
    'aria-label': string;
  }) => (
    <a href={href} aria-label={label}>
      {children}
    </a>
  ),
}));
vi.mock('@/features/reports/hooks/use-format-currency', () => ({
  useFormatCurrency: () => ({ format: (amount: number) => amount + ' €' }),
}));

it('uses words for delta direction and signs for linked credit, expense and compensated amounts', () => {
  render(
    <NextIntlClientProvider
      locale="it"
      timeZone="Europe/Rome"
      messages={{ Reports: { Changes: messages.Reports.Changes } }}
    >
      <ReportSpendingChanges
        comparison={{
          currentSpending: -50,
          previousSpending: 30,
          expenseDelta: -80,
          netDelta: -6,
          drivers: [
            {
              id: 'a',
              key: 'fuel',
              name: 'Carburante',
              current: { total: -50, contributionCount: 1 },
              previous: { total: 30, contributionCount: 1 },
              delta: -80,
            },
            {
              id: 'b',
              key: 'food',
              name: 'Spesa',
              current: { total: 0, contributionCount: 2 },
              previous: { total: 0, contributionCount: 0 },
              delta: 0,
            },
          ],
        }}
        periods={{ current: '1–12 febbraio', previous: '1–12 gennaio' }}
        href={(_, side) => '/' + side}
      />
    </NextIntlClientProvider>
  );
  const region = screen.getByRole('region', { name: 'Come sono cambiate le spese' });
  expect(within(region).getAllByText('80 € in meno')).toHaveLength(2);
  expect(within(region).getByText('Saldo: 6 € in meno')).toBeInTheDocument();
  expect(
    within(region).getByRole('link', { name: 'Movimenti di Carburante, 1–12 gennaio: -30 €' })
  ).toHaveAttribute('href', '/previous');
  expect(
    within(region).getByRole('link', { name: 'Movimenti di Carburante, 1–12 febbraio: +50 €' })
  ).toHaveAttribute('href', '/current');
  expect(
    within(region).getByRole('link', { name: 'Movimenti di Spesa, 1–12 febbraio: 0 €' })
  ).toHaveAttribute('href', '/current');
  expect(within(region).getAllByRole('link')).toHaveLength(3);
});
