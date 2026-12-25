'use server';

import { revalidatePath } from 'next/cache';
import { getPageGroupRoster } from '@/lib/auth/group-roster';

export async function retryGroupRosterAction() {
  const roster = await getPageGroupRoster();
  if (roster.status === 'available') revalidatePath('/[locale]', 'layout');
  return roster;
}
