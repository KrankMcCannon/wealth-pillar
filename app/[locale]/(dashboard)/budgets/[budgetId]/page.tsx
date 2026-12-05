/**
 * Budget Detail Page - Server Component
 */

import { getTranslations } from 'next-intl/server';
import { resolvePageContext } from '@/lib/auth/page-auth';
import { getBudgetDetailPageData } from '@/server/use-cases/pages/budget-detail-page.use-case';
import BudgetDetailContent from './budget-detail-content';

type Props = Readonly<{
  params: Promise<{ locale: string; budgetId: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}>;

async function BudgetDetailPageData({ params, searchParams }: Props) {
  const [{ currentUser, groupId }, { budgetId }, query] = await Promise.all([
    resolvePageContext(params),
    params,
    searchParams,
  ]);
  const selection = {
    category: typeof query.category === 'string' ? query.category : undefined,
    cursor: typeof query.cursor === 'string' ? query.cursor : undefined,
  };

  const pageDataPromise = getBudgetDetailPageData(groupId, budgetId, currentUser, selection).catch(
    async (err) => {
      if (err instanceof Error && (err.message === 'NOT_FOUND' || 'digest' in err)) {
        throw err;
      }
      const t = await getTranslations('Errors');
      throw new Error(t('loadFailedBudgets'), { cause: err });
    }
  );

  return <BudgetDetailContent currentUser={currentUser} pageDataPromise={pageDataPromise} />;
}

export default function BudgetDetailPage(props: Props) {
  return <BudgetDetailPageData {...props} />;
}
