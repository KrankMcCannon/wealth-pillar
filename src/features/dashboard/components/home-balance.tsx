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
      className={cn(stitchHome.briefingPanel, 'gap-2')}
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
      {reserve !== 0 ? (
        <dl className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1 border-t border-border/50 pt-2 text-sm">
          <dt className="text-muted-foreground">{t('reserveLabel')}</dt>
          <dd className="ml-auto">
            <Amount type="balance" size="sm">
              {reserve}
            </Amount>
          </dd>
        </dl>
      ) : null}
    </section>
  );
}
