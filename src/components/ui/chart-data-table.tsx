'use client';

import { useState } from 'react';
import { useTranslations } from 'next-intl';
import { SectionDisclosure } from '@/components/shared/section-disclosure';

export function ChartDataTable<T>({
  caption,
  columns,
  rows,
  rowKey,
  label,
  value,
}: Readonly<{
  caption: string;
  columns: readonly [string, string];
  rows: readonly T[];
  rowKey: (row: T, index: number) => string | number;
  label: (row: T) => string | number;
  value: (row: T) => string;
}>) {
  const [open, setOpen] = useState(false);
  const t = useTranslations('Common');
  return (
    <SectionDisclosure
      label={t('chartData')}
      onToggle={(event) => setOpen(event.currentTarget.open)}
    >
      {open && (
        <table className="w-full table-fixed text-sm [overflow-wrap:anywhere]">
          <caption className="sr-only">{caption}</caption>
          <thead>
            <tr>
              <th scope="col" className="py-2 text-left">
                {columns[0]}
              </th>
              <th scope="col" className="py-2 text-right">
                {columns[1]}
              </th>
            </tr>
          </thead>
          <tbody>
            {rows.map((row, i) => (
              <tr key={rowKey(row, i)} className="border-t border-border">
                <th scope="row" className="py-2 text-left font-normal">
                  {label(row)}
                </th>
                <td className="text-right tabular-nums">{value(row)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </SectionDisclosure>
  );
}
