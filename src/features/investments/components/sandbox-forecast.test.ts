import { describe, it, expect } from 'vitest';
import { buildForecastSeries, parseForecastInput } from '../utils/forecast';

describe('forecast inputs', () => {
  it.each([
    ['125,50', 'it'],
    ['125.50', 'en'],
  ])('parses %s using the %s locale', (input, locale) => {
    expect(parseForecastInput(input, 'amount', locale)).toEqual({ kind: 'value', value: 125.5 });
  });

  it('does not turn blank or unfinished input into a different scenario', () => {
    expect(parseForecastInput('', 'amount', 'it')).toEqual({ kind: 'empty' });
    expect(parseForecastInput('125,', 'amount', 'it')).toEqual({ kind: 'intermediate' });
    expect(parseForecastInput('-', 'rate', 'en')).toEqual({ kind: 'intermediate' });
    expect(parseForecastInput('0', 'amount', 'en')).toEqual({ kind: 'value', value: 0 });
  });

  it('checks bounds instead of silently clamping values', () => {
    expect(parseForecastInput('0', 'years', 'en')).toEqual({ kind: 'range' });
    expect(parseForecastInput('999', 'years', 'en')).toEqual({ kind: 'range' });
    expect(parseForecastInput('51', 'rate', 'it')).toEqual({ kind: 'range' });
    expect(parseForecastInput('1000000000001', 'amount', 'it')).toEqual({ kind: 'range' });
    expect(parseForecastInput('-50,0', 'rate', 'it')).toEqual({ kind: 'value', value: -50 });
    expect(parseForecastInput('80', 'years', 'en')).toEqual({ kind: 'value', value: 80 });
  });

  it('rejects ambiguous grouping, scientific notation, partial years and extra decimals', () => {
    expect(parseForecastInput('1.234', 'amount', 'it')).toEqual({ kind: 'format' });
    expect(parseForecastInput('1e3', 'amount', 'en')).toEqual({ kind: 'format' });
    expect(parseForecastInput('1.5', 'years', 'en')).toEqual({ kind: 'format' });
    expect(parseForecastInput('12,345', 'amount', 'it')).toEqual({ kind: 'format' });
  });
});

describe('buildForecastSeries', () => {
  it('applies compound growth without discarding cents before display', () => {
    const data = buildForecastSeries(125.5, 2, 10);
    expect(data).toHaveLength(3);
    expect(data[0]?.amount).toBe(125.5);
    expect(data[1]?.amount).toBeCloseTo(138.05);
    expect(data[2]?.amount).toBeCloseTo(151.855);
  });
});
