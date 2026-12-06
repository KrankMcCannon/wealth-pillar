import type { ComponentProps } from 'react';
import { ReportsPageData } from '../reports-page-data';

export default function Page(props: Omit<ComponentProps<typeof ReportsPageData>, 'view'>) {
  return <ReportsPageData {...props} view="categories" />;
}
