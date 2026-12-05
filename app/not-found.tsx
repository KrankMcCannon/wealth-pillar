import Link from 'next/link';
import { Suspense } from 'react';
import { getLocale, getTranslations } from 'next-intl/server';
import { RouteEmptyState } from '@/components/shared/route-empty-state';
import { stitchSurface } from '@/styles/home-design-foundation';
import it from '@/messages/it.json';
import './globals.css';

export default function NotFound() {
  // Unmatched URLs use Next's system 404, outside the localized layout.
  // Read the locale from the existing proxy without adding a catch-all that
  // would turn an unmatched request into a streamed HTTP 200.
  return (
    <>
      <noscript>
        <NotFoundContent locale="it" {...it.NotFound} />
      </noscript>
      <Suspense fallback={null}>
        <LocalizedNotFound />
      </Suspense>
    </>
  );
}

async function LocalizedNotFound() {
  const locale = await getLocale();
  const t = await getTranslations({ locale, namespace: 'NotFound' });
  return (
    <NotFoundContent
      locale={locale}
      title={t('title')}
      description={t('description')}
      home={t('home')}
    />
  );
}

function NotFoundContent({
  locale,
  title,
  description,
  home,
}: Readonly<{ locale: string; title: string; description: string; home: string }>) {
  return (
    <main
      lang={locale}
      className="flex min-h-dvh w-full items-center justify-center bg-background px-4"
    >
      <RouteEmptyState title={title} description={description} role="status">
        <Link href={`/${locale}/home`} className={stitchSurface.primaryCta}>
          {home}
        </Link>
      </RouteEmptyState>
    </main>
  );
}
