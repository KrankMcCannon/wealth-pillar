'use client';

import type { ReactNode } from 'react';
import { ChevronRight } from 'lucide-react';
import { stitchSettings as s } from '@/styles/home-design-foundation';
import { cn } from '@/lib/utils';
import { useMounted } from '@/hooks/use-mounted';

export interface SettingsRowProps {
  icon: ReactNode;
  label: string;
  value?: ReactNode | undefined;
  onClick?: (() => void) | undefined;
  href?: string | undefined;
  showChevron?: boolean | undefined;
  divider?: boolean | undefined;
  trailing?: ReactNode | undefined;
  className?: string | undefined;
  switchChecked?: boolean | undefined;
  /** Skip the circular icon well (category badges already have their own shape). */
  bareIcon?: boolean | undefined;
}

export function SettingsRow({
  icon,
  label,
  value,
  onClick,
  href,
  showChevron = true,
  divider = true,
  trailing,
  className,
  switchChecked,
  bareIcon = false,
}: Readonly<SettingsRowProps>) {
  const mounted = useMounted();
  const rowClassName = cn(s.row, divider && s.rowDivider, className);
  const valueText = typeof value === 'string' && value.trim() ? value.trim() : undefined;
  const ariaLabel = valueText ? `${label}, ${valueText}` : undefined;

  const content = (
    <>
      <div className={s.rowLeft}>
        {bareIcon ? icon : <div className={s.rowIconWrap}>{icon}</div>}
        <span className={s.rowLabel}>{label}</span>
      </div>
      <div className="flex min-w-0 max-w-[55%] items-center gap-2">
        {value ? <span className={s.rowValue}>{value}</span> : null}
        {trailing ??
          (showChevron && (onClick || href) ? (
            <ChevronRight className={s.rowChevron} aria-hidden />
          ) : null)}
      </div>
    </>
  );

  if (href) {
    return (
      <a
        href={href}
        className={rowClassName}
        target="_blank"
        rel="noopener noreferrer"
        {...(ariaLabel ? { 'aria-label': ariaLabel } : {})}
      >
        {content}
      </a>
    );
  }

  if (onClick) {
    return (
      <button
        type="button"
        className={rowClassName}
        onClick={onClick}
        // A server-rendered button cannot handle its action before hydration.
        disabled={!mounted}
        {...(ariaLabel ? { 'aria-label': ariaLabel } : {})}
        {...(switchChecked !== undefined ? { role: 'switch', 'aria-checked': switchChecked } : {})}
      >
        {content}
      </button>
    );
  }

  return <div className={rowClassName}>{content}</div>;
}
