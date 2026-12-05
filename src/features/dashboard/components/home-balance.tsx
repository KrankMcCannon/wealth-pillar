'use client';

import { useTranslations } from 'next-intl';
import { ArrowUpRight } from 'lucide-react';
import { Amount } from '@/components/ui/primitives/amount';
import { Link } from '@/i18n/routing';
import { cn } from '@/lib/utils';
import { stitchHome } from '@/styles/home-design-foundation';

export function HomeBalance({
  spendable,
  reserve,
  href,
}: {
  spendable: number;
  reserve: number;
  href: string;
}) {
  const t = useTranslations('HomeContent');
  return (
    <section
      aria-labelledby="home-spendable-heading"
      className={cn(stitchHome.briefingPanel, 'gap-3 border-primary/20 bg-primary/5')}
    >
      <div className="flex flex-wrap items-center justify-between gap-x-3">
        <h2 id="home-spendable-heading" className={stitchHome.sectionEyebrow}>
          {t('spendableLabel')}
        </h2>
        <Link href={href} prefetch={false} className={cn(stitchHome.viewAllLink, 'gap-1')}>
          {t('spendableViewAll')} <ArrowUpRight size={14} aria-hidden />
        </Link>
      </div>
      <p className="min-w-0 overflow-x-auto leading-none">
        <Amount
          type={spendable < 0 ? 'expense' : 'balance'}
          size="2xl"
          emphasis="strong"
          className={cn(
            spendable < 0 ? stitchHome.balanceHeroNegative : stitchHome.balanceHero,
            'text-[clamp(2rem,8vw,3.5rem)] leading-none tracking-[-0.04em]'
          )}
        >
          {spendable}
        </Amount>
      </p>
      <p className="text-sm text-muted-foreground">{t('spendableHint')}</p>
      {reserve !== 0 ? (
        <p className="text-sm text-muted-foreground">
          {t('reserveLabel')}:{' '}
          <Amount type="balance" size="sm" className="inline text-foreground">
            {reserve}
          </Amount>
        </p>
      ) : null}
    </section>
  );
}
