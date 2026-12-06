import { navigation } from 'next/cache';
import { redirect } from 'next/navigation';
import { requireUserAuth } from '@/lib/auth/page-auth';
import { isAdmin } from '@/lib/utils/permissions';
import { withTimeout } from '@/lib/utils/with-timeout';
import { InvitationsDirectoryPage } from '@/features/settings/components/invitations-directory-page';
import {
  loadInvitationDirectory,
  parseInvitationCursor,
} from '@/server/use-cases/groups/invitation-directory.use-case';

export default async function Page({
  params,
  searchParams,
}: Readonly<{
  params: Promise<{ locale: string }>;
  searchParams: Promise<{ before?: string | string[] }>;
}>) {
  await navigation();
  const { currentUser, locale } = await requireUserAuth(params);
  const groupId = currentUser.group_id;
  if (!isAdmin(currentUser) || !groupId) redirect(`/${locale}/settings`);
  const before = parseInvitationCursor((await searchParams).before);
  const result = await withTimeout(loadInvitationDirectory(currentUser, before), 2500, null);
  return (
    <InvitationsDirectoryPage
      groupId={groupId}
      currentUserId={currentUser.id}
      isFirstPage={!before}
      result={result}
    />
  );
}
