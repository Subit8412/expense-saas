import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import { and, desc, eq, ne, or } from "drizzle-orm";
import { createExpenseSchema, idSchema, listExpensesSchema, type ExpenseStatus } from "@repo/shared";
import { db } from "../db/client.js";
import { auditLogs, expenses } from "../db/schema.js";
import { requireAuth, requireRole } from "../auth/guards.js";
import type { Auth } from "../auth/tokens.js";

// Every query goes through this: own organization only.
// Employees see their own expenses. Reviewers also see others, except drafts.
export const visible = ({ organizationId, userId, role }: Auth) =>
  and(
    eq(expenses.organizationId, organizationId),
    role === "employee"
      ? eq(expenses.submitterId, userId)
      : or(eq(expenses.submitterId, userId), ne(expenses.status, "draft")),
  );

type Step = { action: string; from: ExpenseStatus; to: ExpenseStatus; review: boolean };

const steps: Record<string, Step> = {
  submit: { action: "expense.submitted", from: "draft", to: "submitted", review: false },
  approve: { action: "expense.approved", from: "submitted", to: "approved", review: true },
  reject: { action: "expense.rejected", from: "submitted", to: "rejected", review: true },
  reimburse: { action: "expense.reimbursed", from: "approved", to: "reimbursed", review: true },
};

async function move(req: FastifyRequest, reply: FastifyReply, step: Step) {
  const id = idSchema.safeParse((req.params as { id: string }).id);
  if (!id.success) return reply.code(404).send({ error: "Not found" });
  const { userId, organizationId } = req.auth;

  const result = await db.transaction(async (tx) => {
    const [expense] = await tx.select().from(expenses)
      .where(and(eq(expenses.id, id.data), visible(req.auth)));
    if (!expense) return { code: 404, body: { error: "Not found" } };

    const own = expense.submitterId === userId;
    if (step.review && own) return { code: 403, body: { error: "You cannot review your own expense" } };
    if (!step.review && !own) return { code: 403, body: { error: "Only the submitter can do this" } };

    // The status condition stops two requests from both making the same move.
    const [updated] = await tx.update(expenses).set({ status: step.to })
      .where(and(eq(expenses.id, expense.id), eq(expenses.status, step.from)))
      .returning();
    if (!updated) return { code: 409, body: { error: `Expense must be ${step.from}` } };

    await tx.insert(auditLogs)
      .values({ organizationId, actorId: userId, action: step.action, expenseId: expense.id });
    return { code: 200, body: updated };
  });

  return reply.code(result.code).send(result.body);
}

export async function expenseRoutes(app: FastifyInstance) {
  const reviewer = [requireAuth, requireRole("manager", "admin")];

  app.post("/expenses", { preHandler: requireAuth }, async (req, reply) => {
    const body = createExpenseSchema.safeParse(req.body);
    if (!body.success) return reply.code(400).send(body.error.issues);
    const { userId, organizationId } = req.auth;

    const expense = await db.transaction(async (tx) => {
      const [created] = await tx.insert(expenses).values({
        ...body.data,
        currency: body.data.currency.toUpperCase(),
        organizationId,
        submitterId: userId,
      }).returning();
      await tx.insert(auditLogs)
        .values({ organizationId, actorId: userId, action: "expense.created", expenseId: created.id });
      return created;
    });
    return reply.code(201).send(expense);
  });

  app.get("/expenses", { preHandler: requireAuth }, async (req, reply) => {
    const query = listExpensesSchema.safeParse(req.query);
    if (!query.success) return reply.code(400).send(query.error.issues);
    const { status } = query.data;
    const items = await db.select().from(expenses)
      .where(and(visible(req.auth), status ? eq(expenses.status, status) : undefined))
      .orderBy(desc(expenses.createdAt))
      .limit(100);
    return { items };
  });

  app.get("/expenses/:id", { preHandler: requireAuth }, async (req, reply) => {
    const id = idSchema.safeParse((req.params as { id: string }).id);
    if (!id.success) return reply.code(404).send({ error: "Not found" });
    const [expense] = await db.select().from(expenses)
      .where(and(eq(expenses.id, id.data), visible(req.auth)));
    return expense ?? reply.code(404).send({ error: "Not found" });
  });

  app.post("/expenses/:id/submit", { preHandler: requireAuth }, (req, reply) => move(req, reply, steps.submit));
  for (const name of ["approve", "reject", "reimburse"]) {
    app.post(`/expenses/:id/${name}`, { preHandler: reviewer }, (req, reply) => move(req, reply, steps[name]));
  }

  app.get("/audit-logs", { preHandler: reviewer }, async (req) => {
    const items = await db.select().from(auditLogs)
      .where(eq(auditLogs.organizationId, req.auth.organizationId))
      .orderBy(desc(auditLogs.createdAt))
      .limit(100);
    return { items };
  });
}
