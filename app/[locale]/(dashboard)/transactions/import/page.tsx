import { Suspense } from 'react';
import { PageLoader } from '@/components/shared/page-loader';
import { requireUserAuth } from '@/lib/auth/page-auth';
import ImportWorkflow from '@/features/transactions/components/import-modal/import-modal';
import { importLedgerReturn } from '@/features/transactions/utils/import-ledger-return';

type Props = Readonly<{
  params: Promise<{ locale: string }>;
  searchParams: Promise<{ ledger?: string | string[] }>;
}>;

async function ImportPageData({ params, searchParams }: Props) {
  const [, { ledger }] = await Promise.all([requireUserAuth(params), searchParams]);
  const backHref = importLedgerReturn(typeof ledger === 'string' ? ledger : undefined);
  return <ImportWorkflow surface="page" backHref={backHref} />;
}

export default function ImportPage(props: Props) {
  return (
    <Suspense fallback={<PageLoader variant="transactions" />}>
      <ImportPageData {...props} />
    </Suspense>
  );
}
