import { z } from 'zod';

export function createAccountFormSchema(nameRequired: string, userRequired: string) {
  return z
    .object({
      name: z.string().trim().min(1, nameRequired),
      type: z.enum(['payroll', 'cash', 'investments', 'savings']),
      liquidity: z.enum(['spendable', 'reserve']),
      user_ids: z.array(z.string()),
      recoveryManagerId: z.string().optional(),
      relinquishManagement: z.boolean().optional(),
      isDefault: z.boolean().default(false),
    })
    .refine(
      (data) =>
        data.user_ids.length > 0 ||
        Boolean(data.recoveryManagerId && data.recoveryManagerId !== 'none'),
      { message: userRequired, path: ['user_ids'] }
    );
}

export type AccountFormInput = z.input<ReturnType<typeof createAccountFormSchema>>;
export type AccountFormData = z.output<ReturnType<typeof createAccountFormSchema>>;
