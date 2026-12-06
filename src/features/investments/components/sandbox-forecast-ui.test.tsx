import { expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { SandboxForecastTab } from './sandbox-forecast-tab';

vi.mock('next-intl', () => ({
  useLocale: () => 'it',
  useTranslations: () => (key: string, values?: { currency?: string; value?: string }) =>
    values?.value
      ? `${key}: ${values.value}`
      : values?.currency
        ? `${key} ${values.currency}`
        : key,
}));
vi.mock('@/providers/currency-provider', () => ({
  useCurrency: () => ({
    currency: 'EUR',
    toBase: (amount: number) => amount,
    toDisplay: (amount: number) => amount,
    format: (amount: number) =>
      new Intl.NumberFormat('it', { style: 'currency', currency: 'EUR' }).format(amount),
  }),
}));
vi.mock('./investment-chart-container', () => ({ InvestmentChartContainer: () => null }));
vi.mock('recharts', () => ({
  ResponsiveContainer: () => null,
  AreaChart: () => null,
  Area: () => null,
  XAxis: () => null,
  YAxis: () => null,
  CartesianGrid: () => null,
  Tooltip: () => null,
}));

it('keeps comma drafts and shows only a valid scenario, with a readable result without the chart', async () => {
  const keys = userEvent.setup();
  render(<SandboxForecastTab />);
  const amount = screen.getByLabelText('fields.initialAmount EUR');
  const rate = screen.getByLabelText('fields.annualReturn');
  const years = screen.getByLabelText('fields.durationYears');
  expect(screen.getByText('completeInputs')).toBeInTheDocument();
  await keys.clear(amount);
  await keys.type(amount, '125,');
  await keys.type(rate, '0');
  expect(amount).toHaveValue('125,');
  expect(amount).toHaveAttribute('aria-invalid', 'true');
  expect(screen.queryByText(/^chartDataSummary/)).not.toBeInTheDocument();

  await keys.type(amount, '50');
  expect(amount).toHaveValue('125,50');
  expect(screen.getByText(/^chartDataSummary: 125,50/)).toBeVisible();

  await keys.clear(years);
  await keys.type(years, '81');
  await keys.tab();
  expect(years).toHaveValue('81');
  expect(years).toHaveAttribute('aria-invalid', 'true');
  expect(screen.queryByText(/^chartDataSummary/)).not.toBeInTheDocument();
});
