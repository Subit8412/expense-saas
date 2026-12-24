// packages/shared/src/index.ts
import { z } from "zod";

export const createExpenseSchema = z.object({
  vendor: z.string().min(1),
  amountMinor: z.number().int().positive(), // 4500 = $45.00
  currency: z.string().length(3),
  spentOn: z.iso.date(),
});
export type CreateExpense = z.infer<typeof createExpenseSchema>;