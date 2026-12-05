import { navigation } from 'next/cache';
import { notFound } from 'next/navigation';
import { getFormatter, getTranslations } from 'next-intl/server';
import { resolvePageContext } from '@/lib/auth/page-auth';
import { AccessScope } from '@/lib/permissions/access-scope';
import { financialDateKey } from '@/lib/utils/financial-date';
import { withReturnTo } from '@/lib/navigation/return-to';
import { Link } from '@/i18n/routing';
import { HomeDashboardMain } from '@/components/layout/home-dashboard-layout';
import { BudgetPeriodsRepository } from '@/server/repositories/budget-periods.repository';
import { UsersRepository } from '@/server/repositories/users.repository';
import { consistentFinancialRead } from '@/server/repositories/db-executor';
import { stitchHome } from '@/styles/home-design-foundation';
import HistoryHeader from './history-header';

const PAGE_SIZE = 20;
const CURSOR = /^(\d{4}-\d{2}-\d{2})_([a-f0-9-]{36})$/i;

function readCursor(raw: string | string[] | undefined) {
  if (raw === undefined) return undefined;
  const match = typeof raw === 'string' ? CURSOR.exec(raw) : null;
  if (!match) return notFound();
  const [, start = '', id = ''] = match;
  if (!/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(id)) return notFound();
  try {
    if (financialDateKey(start) === start) return { start, id };
  } catch {
    // Invalid calendar day is not an index position.
  }
  return notFound();
}

export default async function BudgetHistoryPage({
  params,
  searchParams,
}: Readonly<{
  params: Promise<{ locale: string }>;
  searchParams: Promise<{ user?: string | string[]; before?: string | string[] }>;
}>) {
  await navigation();
  const [{ currentUser, groupId, groupUsers }, query, t, formatter] = await Promise.all([
    resolvePageContext(params),
    searchParams,
    getTranslations('Budgets.History'),
    getFormatter(),
  ]);
  const scope = AccessScope.for(currentUser);
  const ownerId = scope.isAdmin && typeof query.user === 'string' ? query.user : scope.viewerId;
  if (!scope.canViewUser(ownerId) || !groupUsers.some(({ id }) => id === ownerId)) notFound();
  const cursor = readCursor(query.before);
  const result = await consistentFinancialRead(async (executor) => {
    const owner = await UsersRepository.findById(ownerId, executor);
    if (!owner || owner.group_id !== groupId) notFound();
    const rows = await BudgetPeriodsRepository.findHistoryPage(
      ownerId,
      groupId,
      PAGE_SIZE + 1,
      executor,
      cursor
    );
    return { name: owner.name, rows };
  });

  function historyLink(before?: string) {
    const qs = new URLSearchParams({ user: ownerId });
    if (before) qs.set('before', before);
    return `/budgets/history?${qs}`;
  }
  const here = historyLink(typeof query.before === 'string' ? query.before : undefined);
  const display = result.rows.slice(0, PAGE_SIZE);
  const tail = display.at(-1);
  const formatDate = (day: string) =>
    formatter.dateTime(new Date(`${day}T12:00:00Z`), {
      day: 'numeric',
      month: 'short',
      year: 'numeric',
      timeZone: 'Europe/Rome',
    });
  return (
    <HomeDashboardMain id="main-budget-history">
      <HistoryHeader title={t('title')} backHref={`/budgets?user=${encodeURIComponent(ownerId)}`} />
      <section aria-labelledby="closed-budget-heading" className={stitchHome.briefingPanel}>
        <h2 id="closed-budget-heading" className={stitchHome.scanSectionTitle}>
          {t('closedFor', { name: result.name })}
        </h2>
        {display.length ? (
          <ul className="divide-y divide-border/60">
            {display.map((row) => (
              <li key={row.id}>
                <Link
                  prefetch={false}
                  className={stitchHome.plainRow}
                  href={withReturnTo(`/reports/periods/${row.id}`, here)}
                >
                  {formatDate(row.start)} – {formatDate(row.end!)}
                </Link>
              </li>
            ))}
          </ul>
        ) : (
          <p className="text-sm text-muted-foreground">{t('empty')}</p>
        )}
        <div className="flex flex-wrap gap-2">
          {cursor ? (
            <Link prefetch={false} className={stitchHome.viewAllLink} href={historyLink()}>
              {t('latest')}
            </Link>
          ) : null}
          {result.rows.length > PAGE_SIZE && tail ? (
            <Link
              prefetch={false}
              className={stitchHome.viewAllLink}
              href={historyLink(`${tail.start}_${tail.id}`)}
            >
              {t('older')}
            </Link>
          ) : null}
        </div>
      </section>
    </HomeDashboardMain>
  );
}
