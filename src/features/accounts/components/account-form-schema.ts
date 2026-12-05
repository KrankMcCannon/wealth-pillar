import { z } from 'zod';

export function createAccountFormSchema(nameRequired: string, userRequired: string) {
  return z.object({
    name: z.string().trim().min(1, nameRequired),
    type: z.enum(['payroll', 'cash', 'investments', 'savings']),
    liquidity: z.enum(['spendable', 'reserve']),
    user_ids: z.array(z.string()).min(1, userRequired),
    isDefault: z.boolean().default(false),
  });
}

export type AccountFormInput = z.input<ReturnType<typeof createAccountFormSchema>>;
export type AccountFormData = z.output<ReturnType<typeof createAccountFormSchema>>;
