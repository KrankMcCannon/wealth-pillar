/**
 * Domain sign: spend is positive, a credit is negative. Display sign: money
 * leaving is negative and money coming back is positive. Only prose that
 * explicitly supplies direction should use an unsigned magnitude.
 */
export function formatReportSpending(total: number, format: (value: number) => string): string {
  if (total === 0) return format(0);
  return total < 0 ? `+${format(-total)}` : format(-total);
}
