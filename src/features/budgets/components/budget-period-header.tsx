'use client';

import { ChevronDown } from 'lucide-react';
import { useLocale, useTranslations } from 'next-intl';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { Button } from '@/components/ui/button';
import { formatDateShort } from '@/lib/utils/date-utils';

interface BudgetPeriodHeaderProps {
  readonly periodStart: string | null;
  readonly periodEnd: string | null;
  readonly disabled?: boolean;
  readonly onStartSalaryPeriod: () => void;
  readonly onClosePeriod: () => void;
  readonly onEditClosingDate: () => void;
}

export function BudgetPeriodHeader({
  periodStart,
  periodEnd,
  disabled = false,
  onStartSalaryPeriod,
  onClosePeriod,
  onEditClosingDate,
}: BudgetPeriodHeaderProps) {
  const t = useTranslations('Budgets.Page');
  const ux = useTranslations('Budgets.UX');
  const locale = useLocale();

  const periodLabel = periodStart
    ? periodEnd
      ? ux('inclusiveRange', {
          start: formatDateShort(periodStart, locale) + ' ' + periodStart.slice(0, 4),
          end: formatDateShort(periodEnd, locale) + ' ' + periodEnd.slice(0, 4),
        })
      : ux('activeSince', {
          start: formatDateShort(periodStart, locale) + ' ' + periodStart.slice(0, 4),
        })
    : ux('noActiveCycle');

  return (
    <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1">
      <p className="min-w-0 break-words text-sm text-muted-foreground">{periodLabel}</p>

      <DropdownMenu>
        <DropdownMenuTrigger asChild disabled={disabled}>
          <Button type="button" variant="outline" className="min-w-11">
            {t('manageCycle')}
            <ChevronDown className="size-4" aria-hidden />
          </Button>
        </DropdownMenuTrigger>

        <DropdownMenuContent align="end">
          <DropdownMenuItem className="min-h-11" onSelect={onStartSalaryPeriod}>
            {t('startSalaryPeriod')}
          </DropdownMenuItem>
          {periodStart && !periodEnd ? (
            <DropdownMenuItem className="min-h-11" onSelect={onClosePeriod}>
              {t('closePeriod')}
            </DropdownMenuItem>
          ) : null}
          <DropdownMenuItem className="min-h-11" onSelect={onEditClosingDate}>
            {t('editClosingDate')}
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
    </div>
  );
}
