import type { ComponentProps } from 'react';
import { InvestmentsPageData } from '../investments-page-data';

export default function InvestmentsAnalysisPage(
  props: Omit<ComponentProps<typeof InvestmentsPageData>, 'view'>
) {
  return <InvestmentsPageData {...props} view="analysis" />;
}
