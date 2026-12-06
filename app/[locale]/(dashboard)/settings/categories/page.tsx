import { requireUserAuth } from '@/lib/auth/page-auth';
import { CategoriesDirectoryPage } from '@/features/settings/components/categories-directory-page';

export default async function Page({ params }: Readonly<{ params: Promise<{ locale: string }> }>) {
  await requireUserAuth(params);
  return <CategoriesDirectoryPage />;
}
