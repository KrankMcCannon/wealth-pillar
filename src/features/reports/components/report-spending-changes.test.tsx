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

it('explains direction without signed amounts and names each drill-in by period and category', () => {
  render(
    <NextIntlClientProvider
      locale="it"
      timeZone="Europe/Rome"
      messages={{ Reports: { Changes: messages.Reports.Changes } }}
    >
      <ReportSpendingChanges
        comparison={{
          currentExpenses: 120,
          previousExpenses: 140,
          expenseDelta: -20,
          netDelta: -6,
          otherExpenseDelta: 10,
          drivers: [
            { id: 'a', key: 'fuel', name: 'Carburante', current: 0, previous: 30, delta: -30 },
          ],
        }}
        periods={{ current: '1–12 febbraio', previous: '1–12 gennaio' }}
        href={(_, side) => '/' + side}
      />
    </NextIntlClientProvider>
  );
  const region = screen.getByRole('region', { name: 'Come sono cambiate le spese' });
  expect(within(region).getByText('20 € in meno di spesa')).toBeInTheDocument();
  expect(within(region).getByText('Saldo entrate e uscite in calo di 6 €')).toBeInTheDocument();
  expect(
    within(region).getByText('Altre categorie e rettifiche: 10 € in più di spesa')
  ).toBeInTheDocument();
  expect(
    within(region).getByRole('link', { name: 'Movimenti di Carburante, 1–12 gennaio: 30 €' })
  ).toHaveAttribute('href', '/previous');
  expect(within(region).getAllByRole('link')).toHaveLength(1);
  expect(region).not.toHaveTextContent(/(?:\+|-)\d+ €/);
});
