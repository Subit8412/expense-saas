import type { FastifyInstance } from "fastify";
import { and, desc, eq, gte, inArray, lte, ne, sql } from "drizzle-orm";
import { reportSchema } from "@repo/shared";
import { db } from "./db/client.js";
import { auditLogs, expenses, users } from "./db/schema.js";
import { requireAuth, requireRole } from "./auth/guards.js";

function filters(organizationId: string, query: unknown) {
  const { from, to, category } = reportSchema.parse(query);
  return [
    eq(expenses.organizationId, organizationId),
    from ? gte(expenses.spentOn, from) : undefined,
    to ? lte(expenses.spentOn, to) : undefined,
    category ? eq(expenses.category, category) : undefined,
  ];
}

// Quote every cell, and stop spreadsheets from running text as a formula.
const cell = (value: unknown) => {
  const text = String(value);
  return `"${(/^[=+\-@\t\r]/.test(text) ? `'${text}` : text).replace(/"/g, '""')}"`;
};

const verbs: Record<string, string> = {
  "expense.created": "created", "expense.updated": "updated", "expense.receipt_added": "added a receipt to",
  "expense.submitted": "submitted", "expense.approved": "approved",
  "expense.rejected": "rejected", "expense.reimbursed": "reimbursed",
};

export async function analyticsRoutes(app: FastifyInstance) {
  const options = { preHandler: [requireAuth, requireRole("manager", "admin")] };

  // Totals are grouped by currency: adding rupees to dollars would be meaningless.
  app.get("/analytics", options, async (req) => {
    const month = sql<string>`to_char(${expenses.spentOn}, 'YYYY-MM')`;
    const items = await db.select({
      month, category: expenses.category, currency: expenses.currency,
      total: sql<number>`sum(${expenses.amountMinor})`.mapWith(Number),
    }).from(expenses)
      .where(and(...filters(req.auth.organizationId, req.query), inArray(expenses.status, ["approved", "reimbursed"])))
      .groupBy(month, expenses.category, expenses.currency)
      .orderBy(month);
    return { items };
  });

  app.get("/expenses/export.csv", options, async (req, reply) => {
    const rows = await db.select({ e: expenses, email: users.email }).from(expenses)
      .innerJoin(users, eq(users.id, expenses.submitterId))
      .where(and(...filters(req.auth.organizationId, req.query), ne(expenses.status, "draft")))
      .orderBy(expenses.spentOn);
    const lines = [["Date", "Vendor", "Category", "Submitted by", "Currency", "Amount", "Status"],
      ...rows.map(({ e, email }) => [e.spentOn, e.vendor, e.category, email, e.currency, (e.amountMinor / 100).toFixed(2), e.status])];
    return reply.type("text/csv; charset=utf-8").send(lines.map((l) => l.map(cell).join(",")).join("\r\n"));
  });

  app.get("/activity", options, async (req) => {
    const rows = await db.select({ log: auditLogs, email: users.email, e: expenses }).from(auditLogs)
      .innerJoin(users, eq(users.id, auditLogs.actorId))
      .innerJoin(expenses, eq(expenses.id, auditLogs.expenseId))
      .where(eq(auditLogs.organizationId, req.auth.organizationId))
      .orderBy(desc(auditLogs.createdAt))
      .limit(100);
    return {
      items: rows.map(({ log, email, e }) => ({
        id: log.id,
        createdAt: log.createdAt,
        text: `${email} ${verbs[log.action] ?? log.action} ${e.vendor} (${e.currency} ${(e.amountMinor / 100).toFixed(2)})`,
      })),
    };
  });
}
