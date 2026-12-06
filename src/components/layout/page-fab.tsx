'use client';

import { useMounted } from '@/hooks/use-mounted';
import { focusModalOpener } from '@/lib/navigation/focus-modal-opener';
import { Plus } from 'lucide-react';
import { stitchFab } from '@/styles/home-design-foundation';
import { cn } from '@/lib';

export interface PageFabProps {
  onClick: () => void;
  ariaLabel: string;
  testId?: string;
  className?: string;
  hidden?: boolean;
}

export function PageFab({ onClick, ariaLabel, testId, className, hidden }: Readonly<PageFabProps>) {
  const mounted = useMounted();
  if (hidden) return null;

  return (
    <button
      type="button"
      disabled={!mounted}
      data-testid={testId}
      onClick={(event) => {
        focusModalOpener(event.currentTarget);
        onClick();
      }}
      className={cn(stitchFab.pageAdd, className)}
      aria-label={ariaLabel}
    >
      <Plus className={stitchFab.pageAddIcon} aria-hidden />
    </button>
  );
}
