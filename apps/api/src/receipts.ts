import { randomUUID } from "node:crypto";
import { GetObjectCommand, HeadObjectCommand, PutObjectCommand, S3Client } from "@aws-sdk/client-s3";
import { getSignedUrl } from "@aws-sdk/s3-request-presigner";
import type { FastifyInstance, FastifyRequest } from "fastify";
import { and, eq } from "drizzle-orm";
import { idSchema, receiptConfirmSchema, receiptUploadSchema } from "@repo/shared";
import { db } from "./db/client.js";
import { auditLogs, expenses } from "./db/schema.js";
import { requireAuth } from "./auth/guards.js";
import { visible } from "./expenses/routes.js"; import { enqueueReceipt } from "./ocr.js"; import { scanLimitReached } from "./billing.js";

const Bucket = "receipts";

// A signed URL only works on the host it was signed for. Locally that is whatever
// host the caller used (localhost or your Wi-Fi IP). In production set S3_ENDPOINT.
const s3 = (host: string) => new S3Client({
  endpoint: process.env.S3_ENDPOINT ?? `http://${host}:8333`,
  region: "us-east-1",
  forcePathStyle: true,
  requestChecksumCalculation: "WHEN_REQUIRED",
  credentials: {
    accessKeyId: process.env.S3_ACCESS_KEY ?? "localdev",
    secretAccessKey: process.env.S3_SECRET_KEY ?? "localdevsecret",
  },
});

async function findExpense(req: FastifyRequest) {
  const id = idSchema.safeParse((req.params as { id: string }).id);
  if (!id.success) return undefined;
  const [expense] = await db.select().from(expenses).where(and(eq(expenses.id, id.data), visible(req.auth)));
  return expense;
}

export async function receiptRoutes(app: FastifyInstance) {
  const options = { preHandler: requireAuth };

  app.post("/expenses/:id/receipt-url", options, async (req, reply) => {
    const body = receiptUploadSchema.safeParse(req.body);
    if (!body.success) return reply.code(400).send(body.error.issues);
    const expense = await findExpense(req);
    if (!expense || expense.submitterId !== req.auth.userId) return reply.code(404).send({ error: "Not found" });
    if (expense.status !== "draft") return reply.code(409).send({ error: "Expense must be draft" });

    const key = `${expense.organizationId}/${expense.id}/${randomUUID()}.jpg`;
    const command = new PutObjectCommand({ Bucket, Key: key, ContentType: "image/jpeg", ContentLength: body.data.size });
    const url = await getSignedUrl(s3(req.hostname), command, {
      expiresIn: 120,
      signableHeaders: new Set(["content-type", "content-length"]),
    });
    return { url, key };
  });

  app.post("/expenses/:id/receipt", options, async (req, reply) => {
    const body = receiptConfirmSchema.safeParse(req.body);
    if (!body.success) return reply.code(400).send(body.error.issues);
    const expense = await findExpense(req);
    if (!expense || expense.submitterId !== req.auth.userId) return reply.code(404).send({ error: "Not found" });
    if (await scanLimitReached(req.auth.organizationId)) return reply.code(402).send({ error: "Free scan limit reached" }); const { key } = body.data;
    if (!key.startsWith(`${expense.organizationId}/${expense.id}/`)) return reply.code(400).send({ error: "Wrong file" });

    // Never trust the client: check that the file really arrived.
    const head = await s3("localhost").send(new HeadObjectCommand({ Bucket, Key: key })).catch(() => null);
    if (!head || (head.ContentLength ?? 0) > 5_000_000) return reply.code(400).send({ error: "Upload not found" });

    const saved = await db.transaction(async (tx) => {
      const [updated] = await tx.update(expenses).set({ receiptKey: key, ocrStatus: "pending", ocrResult: null })
        .where(and(eq(expenses.id, expense.id), eq(expenses.status, "draft"))).returning();
      if (updated) await tx.insert(auditLogs).values({
        organizationId: expense.organizationId, actorId: req.auth.userId,
        action: "expense.receipt_added", expenseId: expense.id,
      });
      return updated;
    });
    if (saved) await enqueueReceipt(saved.id); return saved ?? reply.code(409).send({ error: "Expense must be draft" });
  });

  app.get("/expenses/:id/receipt-url", options, async (req, reply) => {
    const expense = await findExpense(req);
    if (!expense?.receiptKey) return reply.code(404).send({ error: "No receipt" });
    const command = new GetObjectCommand({ Bucket, Key: expense.receiptKey });
    return { url: await getSignedUrl(s3(req.hostname), command, { expiresIn: 300 }) };
  });
}
