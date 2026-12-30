import { z } from "zod";

export const categories = ["travel", "meals", "software", "office", "other"] as const; export const createExpenseSchema = z.object({ category: z.enum(categories).default("other"),
  vendor: z.string().min(1),
  amountMinor: z.number().int().positive(), // 4500 = $45.00
  currency: z.string().length(3),
  spentOn: z.iso.date(),
});
export type CreateExpense = z.infer<typeof createExpenseSchema>;

const email = z.email();
const password = z.string().min(8).max(128);

export const signupSchema = z.object({
  organizationName: z.string().min(2).max(100),
  email,
  password,
});
export const loginSchema = z.object({ email, password });
export const refreshSchema = z.object({ refreshToken: z.string().min(1) });
export const addMemberSchema = z.object({
  email,
  password,
  role: z.enum(["manager", "employee"]),
});
export type Role = "admin" | "manager" | "employee";

export const expenseStatuses = ["draft", "submitted", "approved", "rejected", "reimbursed"] as const;
export type ExpenseStatus = (typeof expenseStatuses)[number];
export const listExpensesSchema = z.object({ status: z.enum(expenseStatuses).optional() });
export const idSchema = z.uuid();

export const receiptUploadSchema = z.object({ size: z.number().int().positive().max(5_000_000) });
export const receiptConfirmSchema = z.object({ key: z.string().max(200) });

// What the AI reads from a receipt. A bad field becomes null instead of failing everything.
export const receiptDataSchema = z.object({
  vendor: z.string().min(1).max(200).nullable().catch(null),
  amount: z.number().positive().max(10_000_000).nullable().catch(null),
  currency: z.string().length(3).nullable().catch(null),
  date: z.iso.date().nullable().catch(null),
});
export type ReceiptData = z.infer<typeof receiptDataSchema>;
export const reportSchema = z.object({ from: z.iso.date().optional(), to: z.iso.date().optional(), category: z.enum(categories).optional() });
