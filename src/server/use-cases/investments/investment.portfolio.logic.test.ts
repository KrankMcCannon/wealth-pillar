import { afterEach, beforeEach, describe, it, expect, vi } from 'vitest';
import {
  buildPortfolioHistory,
  buildPortfolioHistoryWithSnapshots,
  enrichPortfolioFromInvestments,
  type SeriesIndex,
} from './investment.portfolio.logic';
import type { investments } from '@/server/db/schema';

type InvestmentRow = typeof investments.$inferSelect;

function row(overrides: Partial<InvestmentRow> = {}): InvestmentRow {
  return {
    id: 'inv-1',
    user_id: 'user-1',
    group_id: 'group-1',
    name: 'Test ETF',
    symbol: 'AAA',
    amount: '1000',
    shares_acquired: '2',
    currency: 'EUR',
    currency_rate: '1',
    tax_paid: '10',
    net_earn: '0',
    created_at: new Date('2024-01-01T12:00:00Z'),
    updated_at: new Date('2024-01-01T12:00:00Z'),
    ...overrides,
  } as InvestmentRow;
}

describe('enrichPortfolioFromInvestments', () => {
  const seriesIndex: SeriesIndex = {
    AAA: [
      { date: '2024-01-01', close: 10 },
      { date: '2024-06-01', close: 20 },
    ],
  };

  it('computes summary totals and return percent', () => {
    const { summary, investments } = enrichPortfolioFromInvestments([row()], seriesIndex);

    expect(investments[0]?.currentValue).toBe(40);
    expect(summary.totalInvested).toBe(1000);
    expect(summary.totalTaxPaid).toBe(10);
    expect(summary.totalPaid).toBe(1010);
    expect(summary.totalReturn).toBe(40 - 1010);
    expect(summary.totalReturnPercent).toBeCloseTo(((40 - 1010) / 1010) * 100, 5);
  });

  it('returns zero return percent when nothing was paid', () => {
    const { summary } = enrichPortfolioFromInvestments(
      [row({ amount: '0', tax_paid: '0' })],
      seriesIndex
    );
    expect(summary.totalReturnPercent).toBe(0);
  });

  it('marks missing valuations and portfolio returns unavailable, without losing invested cost', () => {
    const result = enrichPortfolioFromInvestments([row(), row({ symbol: 'MISSING' })], seriesIndex);
    expect(result.investments[1]).toMatchObject({
      currentPrice: null,
      currentValue: null,
      totalGain: null,
    });
    expect(result.summary).toMatchObject({
      totalPaid: 2020,
      totalCurrentValue: null,
      totalReturn: null,
      totalReturnPercent: null,
    });
  });
  it('does not use a future quote as the acquisition value', () => {
    const result = enrichPortfolioFromInvestments([row()], {
      AAA: [{ date: '2024-02-01', close: 20 }],
    });
    expect(result.investments[0]?.initialValue).toBeNull();
    expect(result.summary.totalInitialValue).toBeNull();
  });

  it('values only acquired lots as of the Rome accounting day and preserves future rows', () => {
    const active = row({ amount: '30', tax_paid: '5' });
    // 23:30 UTC is already the next accounting day in Rome.
    const future = row({
      id: 'future',
      symbol: 'BBB',
      amount: '500',
      tax_paid: '20',
      created_at: new Date('2024-06-01T23:30:00Z'),
    });
    const quotes = {
      ...seriesIndex,
      BBB: [{ date: '2024-06-01', close: 100 }],
    };

    const result = enrichPortfolioFromInvestments([active, future], quotes, '2024-06-01');
    expect(result.summary).toMatchObject({
      totalInvested: 30,
      totalTaxPaid: 5,
      totalPaid: 35,
      totalCurrentValue: 40,
      totalReturn: 5,
    });
    expect(result.investedAllocation).toEqual([{ symbol: 'AAA', value: 35 }]);
    expect(result.marketValueAllocation).toEqual([{ symbol: 'AAA', value: 40 }]);
    expect(result.investments[1]).toMatchObject({
      id: 'future',
      totalPaid: 520,
      priceDate: null,
      currentPrice: null,
      currentValue: null,
      initialValue: null,
      totalGain: null,
    });

    const onPurchaseDay = enrichPortfolioFromInvestments([active, future], quotes, '2024-06-02');
    expect(onPurchaseDay.summary.totalCurrentValue).toBe(240);
    expect(onPurchaseDay.marketValueAllocation).toEqual([
      { symbol: 'BBB', value: 200 },
      { symbol: 'AAA', value: 40 },
    ]);
  });

  it('uses market FX for current exposure rather than paid amount or historical FX', () => {
    const lots = [
      row({ amount: '5000', tax_paid: '20', shares_acquired: '1' }),
      row({
        id: 'usd',
        symbol: 'BBB',
        amount: '5000',
        tax_paid: '70',
        shares_acquired: '1',
        currency: 'USD',
        currency_rate: '0.5',
      }),
    ];
    const quotes = {
      AAA: [{ date: '2024-01-02', close: 8000 }],
      BBB: [{ date: '2024-01-02', close: 5000 }],
    };
    const result = enrichPortfolioFromInvestments(
      lots,
      { ...quotes, 'USD/EUR': [{ date: '2024-01-02', close: 0.8 }] },
      '2024-01-02'
    );
    expect(result.investedAllocation).toEqual([
      { symbol: 'BBB', value: 5070 },
      { symbol: 'AAA', value: 5020 },
    ]);
    expect(result.marketValueAllocation).toEqual([
      { symbol: 'AAA', value: 8000 },
      { symbol: 'BBB', value: 4000 },
    ]);
    expect(
      enrichPortfolioFromInvestments(lots, quotes, '2024-01-02').marketValueAllocation
    ).toBeNull();
  });

  it('distinguishes capital paid from market exposure and refuses partial allocations', () => {
    const lots = [
      row({ amount: '5000', tax_paid: '0', shares_acquired: '1' }),
      row({ id: 'b', symbol: 'BBB', amount: '5000', tax_paid: '0', shares_acquired: '1' }),
    ];
    const series = {
      AAA: [{ date: '2024-01-02', close: 8000 }],
      BBB: [{ date: '2024-01-02', close: 4000 }],
    };
    const result = enrichPortfolioFromInvestments(lots, series, '2024-01-02');
    expect(result.investedAllocation.map((entry) => entry.value)).toEqual([5000, 5000]);
    expect(result.marketValueAllocation?.map((entry) => entry.value)).toEqual([8000, 4000]);
    expect(
      enrichPortfolioFromInvestments(lots, { AAA: series.AAA }, '2024-01-02').marketValueAllocation
    ).toBeNull();
  });
});

describe('buildPortfolioHistory', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2024-01-15T18:00:00Z'));
  });
  afterEach(() => vi.useRealTimers());

  it('forward-fills prices across gaps', () => {
    const seriesIndex: SeriesIndex = {
      AAA: [
        { date: '2024-01-01', close: 10 },
        { date: '2024-01-04', close: 14 },
      ],
    };

    const history = buildPortfolioHistory([row()], seriesIndex);
    const day2 = history.find((p) => p.date === '2024-01-02');
    const day3 = history.find((p) => p.date === '2024-01-03');
    const day4 = history.find((p) => p.date === '2024-01-04');

    expect(day2?.value).toBe(20);
    expect(day3?.value).toBe(20);
    expect(day4?.value).toBe(28);
  });

  it('retains every holding over a long closure, seeded by a quote before purchase', () => {
    const history = buildPortfolioHistory([row(), row({ symbol: 'BBB', shares_acquired: '3' })], {
      AAA: [
        { date: '2023-12-29', close: 10 },
        { date: '2024-01-12', close: 12 },
      ],
      BBB: [{ date: '2024-01-01', close: 20 }],
    });
    expect(history.find((p) => p.date === '2024-01-10')?.value).toBe(80);
    expect(history.find((p) => p.date === '2024-01-12')?.value).toBe(84);
    expect(history.at(-1)?.value).toBe(84);
  });
  it('does not emit a partial total or look ahead before an owned asset has a quote', () => {
    const history = buildPortfolioHistory([row(), row({ symbol: 'BBB' })], {
      AAA: [{ date: '2024-01-01', close: 10 }],
      BBB: [{ date: '2024-01-10', close: 20 }],
    });
    expect(history[0]).toEqual({ date: '2024-01-10', value: 60 });
    expect(buildPortfolioHistory([row()], {})).toEqual([]);
  });

  it('does not fabricate a zero-value history point before the first acquisition', () => {
    const future = row({ created_at: new Date('2024-01-16T12:00:00Z') });
    const quotes = { AAA: [{ date: '2024-01-01', close: 10 }] };
    expect(buildPortfolioHistory([future], quotes)).toEqual([]);
    expect(buildPortfolioHistoryWithSnapshots([future.user_id], [future], quotes, [])).toEqual([]);
  });

  it('returns empty history when there are no investments', () => {
    expect(buildPortfolioHistory([], {})).toEqual([]);
  });
});

describe('EUR and USD valuations', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2024-01-15T18:00:00Z'));
  });
  afterEach(() => vi.useRealTimers());
  const series: SeriesIndex = {
    AAA: [{ date: '2024-01-01', close: 200 }],
    'USD/EUR': [
      { date: '2024-01-01', close: 0.8 },
      { date: '2024-01-10', close: 0.86 },
    ],
  };
  it('uses the purchase rate for initial value and dated market rates for current and historical valuations', () => {
    const usd = row({
      currency: 'USD',
      currency_rate: '0.75',
      shares_acquired: '10',
      amount: '1500',
      tax_paid: '0',
    });
    const result = enrichPortfolioFromInvestments([usd, row()], series);
    expect(result.investments[0]?.initialValue).toBe(1500);
    expect(result.investments[0]?.currentValue).toBe(1720);
    expect(result.summary.totalCurrentValue).toBe(2120);
    const history = buildPortfolioHistory([usd], series);
    expect(history.find((p) => p.date === '2024-01-01')?.value).toBe(1600);
    expect(history.at(-1)?.value).toBe(1720);
  });
  it('never substitutes purchase rates, parity or future FX for missing market rates', () => {
    const usd = row({ currency: 'USD', currency_rate: '0.75' });
    const missing = enrichPortfolioFromInvestments([row(), usd], { AAA: series.AAA! });
    expect(missing.summary.totalCurrentValue).toBeNull();
    expect(missing.summary.totalReturn).toBeNull();
    expect(missing.investments[1]?.initialValue).toBe(300);
    const history = buildPortfolioHistory([usd], {
      AAA: series.AAA!,
      'USD/EUR': [{ date: '2024-01-10', close: 0.86 }],
    });
    expect(history[0]).toEqual({ date: '2024-01-10', value: 344 });
    expect(buildPortfolioHistory([usd], { AAA: series.AAA! })).toEqual([]);
  });
});
