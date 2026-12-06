'use client';

import type { MouseEventHandler, ReactNode } from 'react';
import { Link } from '@/i18n/routing';
import { ChevronRight } from 'lucide-react';
import { cn } from '@/lib/utils';
import { stitchHome } from '@/styles/home-design-foundation';

export interface PlainListRowProps {
  title: string;
  meta?: string;
  children: ReactNode;
  href?: string | undefined;
  onClick?: MouseEventHandler<HTMLButtonElement> | undefined;
  testId?: string | undefined;
  ariaLabel?: string | undefined;
  className?: string | undefined;
}

/** Home-density list row. Do not add icons or card chrome — use RowCard for that. */
export function PlainListRow({
  title,
  meta,
  children,
  href,
  onClick,
  testId,
  ariaLabel,
  className,
}: PlainListRowProps) {
  const content = (
    <>
      {/* Leave a readable title column when the value fits; otherwise wrap the whole value. */}
      <span className="min-w-[min(100%,8ch)] flex-1">
        <span className={stitchHome.plainRowTitle}>{title}</span>
        {meta ? <span className={stitchHome.plainRowMeta}>{meta}</span> : null}
      </span>
      <span className="ml-auto flex shrink-0 items-center gap-1 text-right whitespace-nowrap">
        {children}
        {href && <ChevronRight className="size-4 shrink-0" aria-hidden />}
      </span>
    </>
  );

  const rowClassName = cn(stitchHome.plainRow, 'flex-wrap gap-y-1', className);

  if (href) {
    return (
      <Link
        href={href}
        prefetch={false}
        className={rowClassName}
        data-testid={testId}
        aria-label={ariaLabel}
      >
        {content}
      </Link>
    );
  }

  if (onClick) {
    return (
      <button
        type="button"
        onClick={onClick}
        className={rowClassName}
        {...(testId ? { 'data-testid': testId } : {})}
        {...(ariaLabel ? { 'aria-label': ariaLabel } : {})}
      >
        {content}
      </button>
    );
  }

  return (
    <div className={rowClassName} {...(testId ? { 'data-testid': testId } : {})}>
      {content}
    </div>
  );
}
