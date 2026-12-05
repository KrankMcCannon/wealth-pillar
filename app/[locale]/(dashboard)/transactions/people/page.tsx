import { notFound } from 'next/navigation';
import { requireUserAuth } from '@/lib/auth/page-auth';
import {
  listMemberTransferOptions,
  memberTransfersEnabled,
} from '@/server/use-cases/transactions/member-transfers';
import { MemberTransfersContent } from '@/features/transactions/components/member-transfers-content';

export default async function MemberTransfersPage({
  params,
}: Readonly<{ params: Promise<{ locale: string }> }>) {
  const { currentUser } = await requireUserAuth(params);
  if (!currentUser.group_id || !memberTransfersEnabled()) notFound();
  const options = await listMemberTransferOptions(currentUser);
  return (
    <MemberTransfersContent options={options} scope={`${currentUser.group_id}:${currentUser.id}`} />
  );
}
