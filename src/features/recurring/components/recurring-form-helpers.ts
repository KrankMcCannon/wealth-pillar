import { financialDateKey } from '@/lib/utils/financial-date';

export function formatDateForInput(date: string | Date | null | undefined): string {
  if (!date) return '';
  return financialDateKey(date);
}
