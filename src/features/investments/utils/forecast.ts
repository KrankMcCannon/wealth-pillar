export const forecastBounds = {
  amount: { min: 0, max: 1e12, fractionDigits: 2 },
  years: { min: 1, max: 80, fractionDigits: 0 },
  rate: { min: -50, max: 50, fractionDigits: 2 },
} as const;

export type ForecastField = keyof typeof forecastBounds;
export type ForecastInput =
  { kind: 'value'; value: number } | { kind: 'empty' | 'intermediate' | 'format' | 'range' };

function decimalSeparator(locale: string): string {
  return (
    new Intl.NumberFormat(locale).formatToParts(1.1).find(({ type }) => type === 'decimal')
      ?.value ?? '.'
  );
}

/** Parse an ungrouped display value without silently interpreting the other locale's separator. */
export function parseForecastInput(
  raw: string,
  field: ForecastField,
  locale: string
): ForecastInput {
  const input = raw.trim();
  if (!input) return { kind: 'empty' };
  const bounds = forecastBounds[field];
  const decimal = decimalSeparator(locale);
  const signAllowed = bounds.min < 0;
  if (input === '-' && signAllowed) return { kind: 'intermediate' };
  const normalized = decimal === '.' ? input : input.replace(decimal, '.');
  // A dot typed in a comma-decimal locale is not a grouping mark in this editor.
  if ((decimal !== '.' && input.includes('.')) || (!signAllowed && input[0] === '-'))
    return { kind: 'format' };
  if (bounds.fractionDigits > 0 && /^-?(?:\d+)?\.$/.test(normalized))
    return { kind: 'intermediate' };
  const [, fraction] = normalized.split('.');
  if (
    !/^-?(?:\d+|\d*\.\d+)$/.test(normalized) ||
    (fraction !== undefined && fraction.length > bounds.fractionDigits)
  )
    return { kind: 'format' };
  const value = Number(normalized);
  return value >= bounds.min && value <= bounds.max ? { kind: 'value', value } : { kind: 'range' };
}

export function buildForecastSeries(amount: number, years: number, rate: number) {
  const data: Array<{ year: number; amount: number }> = [];
  let current = amount;
  const multiplier = 1 + rate / 100;
  const currentYear = new Date().getFullYear();

  for (let i = 0; i <= years; i++) {
    data.push({ year: currentYear + i, amount: current });
    current *= multiplier;
  }
  return data;
}
