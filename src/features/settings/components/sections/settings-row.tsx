'use client';

import type { MouseEventHandler, ReactNode } from 'react';
import { Link } from '@/i18n/routing';
import { ChevronRight } from 'lucide-react';
import { stitchSettings as s } from '@/styles/home-design-foundation';
import { cn } from '@/lib/utils';
import { useMounted } from '@/hooks/use-mounted';

export interface SettingsRowProps {
  icon: ReactNode;
  label: string;
  value?: ReactNode | undefined;
  onClick?: MouseEventHandler<HTMLButtonElement> | undefined;
  href?: string | undefined;
  /** App route; locale is inherited and navigation stays in the same tab. */
  internalHref?: string | undefined;
  showChevron?: boolean | undefined;
  divider?: boolean | undefined;
  trailing?: ReactNode | undefined;
  className?: string | undefined;
  switchChecked?: boolean | undefined;
  /** Skip the circular icon well (category badges already have their own shape). */
  bareIcon?: boolean | undefined;
  wrapLabel?: boolean | undefined;
}

export function SettingsRow({
  icon,
  label,
  value,
  onClick,
  href,
  internalHref,
  showChevron = true,
  divider = true,
  trailing,
  className,
  switchChecked,
  bareIcon = false,
  wrapLabel = false,
}: Readonly<SettingsRowProps>) {
  const mounted = useMounted();
  const rowClassName = cn(s.row, divider && s.rowDivider, className);
  const valueText = typeof value === 'string' && value.trim() ? value.trim() : undefined;
  const ariaLabel = valueText ? `${label}, ${valueText}` : undefined;

  const content = (
    <>
      <div className={s.rowLeft}>
        {bareIcon ? icon : <div className={s.rowIconWrap}>{icon}</div>}
        <span
          className={
            wrapLabel ? 'min-w-0 [overflow-wrap:anywhere] text-base font-medium' : s.rowLabel
          }
        >
          {label}
        </span>
      </div>
      <div className="flex min-w-0 max-w-[55%] items-center gap-2">
        {value ? <span className={s.rowValue}>{value}</span> : null}
        {trailing ??
          (showChevron && (onClick || href || internalHref) ? (
            <ChevronRight className={s.rowChevron} aria-hidden />
          ) : null)}
      </div>
    </>
  );

  if (internalHref) {
    return (
      <Link
        href={internalHref}
        prefetch={false}
        className={rowClassName}
        {...(ariaLabel ? { 'aria-label': ariaLabel } : {})}
      >
        {content}
      </Link>
    );
  }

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
