import { navigation } from 'next/cache';
import { unstable_rethrow as rethrowNextError } from 'next/navigation';
import { requireGroupId, requireUserAuth } from '@/lib/auth/page-auth';
import { getDashboardSections } from '@/server/use-cases/pages/dashboard.use-case';
import HomeContent from './home-content';

type Props = Readonly<{ params: Promise<{ locale: string }> }>;

async function available<T>(result: Promise<T>): Promise<T | null> {
  // The DB operation already records failures. Do not send backend errors to the browser.
  return result.catch((error: unknown) => {
    rethrowNextError(error);
    return null;
  });
}

export default async function HomePage({ params }: Props) {
  // The tab prefetch warms the loading shell without doing financial reads.
  await navigation();
  const { currentUser } = await requireUserAuth(params);
  const groupId = await requireGroupId(currentUser);
  const sections = getDashboardSections(groupId, currentUser);

  return (
    <HomeContent
      viewer={{ id: currentUser.id, role: currentUser.role }}
      users={available(sections.users.then((rows) => rows.map(({ id, name }) => ({ id, name }))))}
      balances={available(
        sections.balances.then(({ accountBalances: _balances, ...summary }) => summary)
      )}
      budgets={available(sections.budgets)}
      upcoming={available(sections.upcoming)}
      recent={available(sections.recent)}
    />
  );
}
