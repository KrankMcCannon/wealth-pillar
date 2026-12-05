/**
 * Settings Page - Server Component
 *
 * Route `loading.tsx` is the navigation fallback. Do not wrap this file in Suspense.
 */

import { requireUserAuth } from '@/lib/auth/page-auth';
import { getUserPreferencesUseCase } from '@/server/use-cases/users/get-user-preferences.use-case';
import { getGroupByIdUseCase } from '@/server/use-cases/groups/groups.use-cases';
import SettingsContent from './settings-content';
import { withTimeout } from '@/lib/utils/with-timeout';
export default async function SettingsPage({
  params,
}: Readonly<{ params: Promise<{ locale: string }> }>) {
  const { currentUser } = await requireUserAuth(params);

  const [initialPreferences, group] = await Promise.all([
    withTimeout(getUserPreferencesUseCase(currentUser.id), 2500, null, 'userPreferences'),
    currentUser.group_id
      ? withTimeout(getGroupByIdUseCase(currentUser.group_id), 2500, null, 'groupName')
      : Promise.resolve(null),
  ]);
  const initialGroupName = group?.name ?? '';

  return (
    <SettingsContent
      currentUser={currentUser}
      initialPreferences={initialPreferences}
      initialGroupName={initialGroupName}
    />
  );
}
