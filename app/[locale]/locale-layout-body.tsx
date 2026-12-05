import React, { Suspense } from 'react';
import { performanceStage, tracePerformance } from '@/server/db/performance-trace';
import { ClerkProvider } from '@clerk/nextjs';
import { hasLocale, NextIntlClientProvider } from 'next-intl';
import { getMessages, setRequestLocale, getLocale } from 'next-intl/server';
import { NuqsAdapter } from 'nuqs/adapters/next/app';
import { notFound } from 'next/navigation';
import { connection } from 'next/server';
import { Toaster } from '@/components/ui/sonner';
import { ThemeProvider } from '@/components/theme-provider';
import { routing } from '@/i18n/routing';
import { getCurrentUser, getGroupUsers } from '@/lib/auth/cached-auth';
import { withDeadline } from '@/lib/utils/with-deadline';
import { withTimeout } from '@/lib/utils/with-timeout';
import { AccessScope } from '@/lib/permissions/access-scope';
import { isAdmin } from '@/lib/utils/permissions';
import {
  getAccountsByGroupDeduped,
  getAllCategoriesDeduped,
} from '@/server/request-cache/services';
import { getUsedCategoryKeysByGroupUseCase } from '@/server/use-cases/transactions/get-transactions.use-case';
import { ModalProvider } from '@/providers/modal-provider';
import { ReferenceDataUnavailable } from '@/providers/reference-data-unavailable';
import { ReferenceDataInitializer } from '@/providers/reference-data-initializer';
import { UserProvider } from '@/providers/user-provider';
import { CurrencyProvider } from '@/providers/currency-provider';
import { getCurrencySnapshot } from '@/server/use-cases/market-data/currency.use-cases';
import { getUserPreferencesUseCase } from '@/server/use-cases/users/get-user-preferences.use-case';
import type { User } from '@/lib/types';

export function LocaleLayoutHtmlFallback({ className }: { className: string }): React.JSX.Element {
  return (
    <html lang="it" data-scroll-behavior="smooth" suppressHydrationWarning>
      <body
        className={`${className} antialiased min-h-screen bg-background text-foreground`}
        suppressHydrationWarning
      >
        <div className="min-h-screen bg-background" aria-hidden />
      </body>
    </html>
  );
}

/**
 * Resolves locale params + i18n inside the parent Suspense boundary.
 * Clerk waits on `connection()` in a nested hole so html/theme can paint first.
 */
export async function LocaleLayoutBody({
  children,
  params,
  className,
}: {
  children: React.ReactNode;
  params: Promise<{ locale: string }>;
  className: string;
}): Promise<React.JSX.Element> {
  const { locale } = await params;

  if (!hasLocale(routing.locales, locale)) {
    notFound();
  }

  setRequestLocale(locale);
  const messages = await getMessages();

  return (
    <html lang={locale} data-scroll-behavior="smooth" suppressHydrationWarning>
      <body
        className={`${className} antialiased min-h-screen bg-background text-foreground`}
        suppressHydrationWarning
      >
        <NextIntlClientProvider messages={messages}>
          <NuqsAdapter>
            <ThemeProvider
              attribute="class"
              defaultTheme="light"
              enableSystem={false}
              storageKey="wp-theme"
              disableTransitionOnChange
            >
              <Suspense fallback={<div className="min-h-screen bg-background" aria-hidden />}>
                <ClerkRuntime>{children}</ClerkRuntime>
              </Suspense>
              <Toaster />
            </ThemeProvider>
          </NuqsAdapter>
        </NextIntlClientProvider>
      </body>
    </html>
  );
}

async function ClerkRuntime({ children }: { children: React.ReactNode }) {
  // ClerkProvider reads `new Date()` (keyless drift). cacheComponents requires
  // request data first: https://nextjs.org/docs/messages/next-prerender-current-time
  await connection();

  return (
    <ClerkProvider telemetry={false}>
      <Suspense fallback={<div className="min-h-screen bg-background" aria-hidden />}>
        <UserSessionGate>{children}</UserSessionGate>
      </Suspense>
    </ClerkProvider>
  );
}

async function UserSessionGate({ children }: { children: React.ReactNode }) {
  return tracePerformance('session', () => loadSession(children));
}

async function loadSession(children: React.ReactNode) {
  const currentUser = await performanceStage('auth', getCurrentUser);

  if (!currentUser) {
    return children;
  }

  // Session resources are independent. Members do not need a group roster
  // to render the shell or to select an authorized form owner.
  const [currencySnapshot, locale, groupUsers] = await Promise.all([
    performanceStage('preferences', () => getUserPreferencesUseCase(currentUser.id)).then(
      ({ currency }) => performanceStage('currency', () => getCurrencySnapshot(currency ?? 'EUR'))
    ),
    getLocale(),
    currentUser.group_id && isAdmin(currentUser)
      ? performanceStage('members', () => withTimeout(getGroupUsers(), 1500, [currentUser]))
      : Promise.resolve([currentUser]),
  ]);

  const wrapCurrency = (content: React.ReactNode) => (
    <CurrencyProvider key={currentUser.id} snapshot={currencySnapshot} locale={locale}>
      {content}
    </CurrencyProvider>
  );
  const session = (
    <UserProvider currentUser={currentUser} groupUsers={groupUsers}>
      <ModalProvider>{children}</ModalProvider>
    </UserProvider>
  );

  if (!currentUser.group_id) {
    return wrapCurrency(session);
  }

  return wrapCurrency(
    <UserProvider currentUser={currentUser} groupUsers={groupUsers}>
      <Suspense fallback={<ModalProvider>{children}</ModalProvider>}>
        <ReferenceDataGate groupId={currentUser.group_id} currentUser={currentUser}>
          <ModalProvider>{children}</ModalProvider>
        </ReferenceDataGate>
      </Suspense>
    </UserProvider>
  );
}

async function ReferenceDataGate({
  groupId,
  currentUser,
  children,
}: {
  groupId: string;
  currentUser: User;
  children: React.ReactNode;
}) {
  const result = await tracePerformance(
    'reference-data',
    () =>
      Promise.all([
        performanceStage('accounts', () => withDeadline(getAccountsByGroupDeduped(groupId))),
        performanceStage('categories', () =>
          withDeadline(getAllCategoriesDeduped(currentUser.group_id ?? undefined))
        ),
        performanceStage('used-categories', () =>
          withTimeout(getUsedCategoryKeysByGroupUseCase(groupId), 1500, [] as string[])
        ),
      ]).catch(() => null),
    (result) => result === null
  );

  if (!result) {
    return <ReferenceDataUnavailable>{children}</ReferenceDataUnavailable>;
  }
  const [accounts, categories, usedCategoryKeys] = result;
  const scopedAccounts = AccessScope.for(currentUser).filterShared(accounts || []);

  return (
    <ReferenceDataInitializer
      data={{
        accounts: scopedAccounts,
        categories: categories || [],
        usedCategoryKeys: usedCategoryKeys || [],
      }}
    >
      {children}
    </ReferenceDataInitializer>
  );
}
