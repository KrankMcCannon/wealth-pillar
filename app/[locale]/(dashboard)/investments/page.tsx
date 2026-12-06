import type { ComponentProps } from 'react';
import { InvestmentsPageData } from './investments-page-data';

export default function InvestmentsPage(
  props: Omit<ComponentProps<typeof InvestmentsPageData>, 'view'>
) {
  return <InvestmentsPageData {...props} view="overview" />;
}
