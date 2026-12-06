import { z } from 'zod';
import type { useTranslations } from 'next-intl';
import { parseDecimal } from '@/lib/utils/parse-decimal';

export function createBudgetFormSchema(t: ReturnType<typeof useTranslations>) {
  return z.object({
    description: z.string().trim().min(2, t('validation.descriptionMin')),
    amount: z
      .string()
      .min(1, t('validation.amountRequired'))
      .refine((value) => parseDecimal(value) > 0, {
        message: t('validation.amountPositive'),
      }),
    type: z.enum(['monthly', 'annually']),
    icon: z.string().nullable().optional(),
    categories: z.array(z.string()).min(1, t('validation.categoriesRequired')),
    user_id: z.string().min(1, t('validation.userRequired')),
  });
}
