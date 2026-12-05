'use client';

import { usePageHeader } from '@/hooks/use-page-header';

export default function HistoryHeader({ title, backHref }: { title: string; backHref: string }) {
  usePageHeader({ title, backHref });
  return null;
}
