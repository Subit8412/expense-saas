import { createHmac, randomUUID, timingSafeEqual } from "node:crypto";
import { and, count, eq, gte } from "drizzle-orm";
import type { FastifyInstance } from "fastify";
import { SignJWT, jwtVerify } from "jose";
import { db } from "./db/client.js";
import { auditLogs, billingEvents, organizations } from "./db/schema.js";
import { requireAuth, requireRole } from "./auth/guards.js";

// SIMULATED payment provider. It mirrors Stripe's shape; no money moves.
export const FREE_SCANS = 10;
const secret = () => process.env.MOCKPAY_WEBHOOK_SECRET!;
const hmac = (value: string) => createHmac("sha256", secret()).update(value).digest("hex");

async function usage(organizationId: string) {
  const now = new Date();
  const monthStart = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1));
  const [org] = await db.select().from(organizations).where(eq(organizations.id, organizationId));
  const [scans] = await db.select({ used: count() }).from(auditLogs).where(and(
    eq(auditLogs.organizationId, organizationId),
    eq(auditLogs.action, "expense.receipt_added"),
    gte(auditLogs.createdAt, monthStart),
  ));
  return { plan: org.plan, used: scans.used, limit: FREE_SCANS };
}

export async function scanLimitReached(organizationId: string) {
  const { plan, used } = await usage(organizationId);
  return plan !== "pro" && used >= FREE_SCANS;
}

function validSignature(header: string, body: string) {
  const [, time, signature] = header.match(/^t=(\d+),v1=([0-9a-f]{64})$/) ?? [];
  if (!signature || Math.abs(Date.now() / 1000 - Number(time)) > 300) return false;
  return timingSafeEqual(Buffer.from(signature), Buffer.from(hmac(`${time}.${body}`)));
}

const checkoutKey = () => new TextEncoder().encode(`checkout:${secret()}`);
const readCheckout = async (query: unknown) =>
  (await jwtVerify((query as { s?: string }).s ?? "", checkoutKey()).catch(() => null))?.payload;

export async function billingRoutes(app: FastifyInstance) {
  const admin = { preHandler: [requireAuth, requireRole("admin")] };

  app.get("/billing", admin, async (req) => usage(req.auth.organizationId));

  app.post("/billing/checkout", admin, async (req) => {
    const session = await new SignJWT({ org: req.auth.organizationId })
      .setProtectedHeader({ alg: "HS256" }).setJti(randomUUID()).setExpirationTime("15m").sign(checkoutKey());
    return { url: `/api/mockpay/checkout?s=${session}` };
  });

  // The "hosted checkout page" a real provider would serve.
  app.get("/mockpay/checkout", async (req, reply) => {
    if (!(await readCheckout(req.query))) return reply.code(400).send("This checkout link has expired.");
    return reply.type("text/html").send(`<!doctype html><meta name="viewport" content="width=device-width">
      <body style="font-family:sans-serif;max-width:22rem;margin:4rem auto;padding:0 1rem">
      <h1>Test checkout</h1><p>Pro plan: unlimited receipt scans.</p><p><b>Simulated. No money is charged.</b></p>
      <form method="post" enctype="text/plain"><button style="padding:.8rem 1.2rem">Complete test payment</button></form>`);
  });

  app.post("/mockpay/checkout", async (req, reply) => {
    const session = await readCheckout(req.query);
    if (!session) return reply.code(400).send("This checkout link has expired.");
    const body = JSON.stringify({ id: `evt_${session.jti}`, type: "checkout.completed", organizationId: session.org });
    const time = Math.floor(Date.now() / 1000);
    const res = await app.inject({
      method: "POST", url: "/billing/webhook", payload: body,
      headers: { "content-type": "application/json", "mockpay-signature": `t=${time},v1=${hmac(`${time}.${body}`)}` },
    });
    if (res.statusCode !== 200) return reply.code(502).send("Payment could not be confirmed.");
    return reply.redirect("/", 303);
  });

  await app.register(async (hook) => {
    // Signatures are checked against the exact bytes received, so keep the body as text.
    hook.addContentTypeParser("application/json", { parseAs: "string" }, (_req, body, done) => done(null, body));

    hook.post("/billing/webhook", async (req, reply) => {
      const body = req.body as string;
      if (!validSignature(String(req.headers["mockpay-signature"]), body)) {
        return reply.code(401).send({ error: "Bad signature" });
      }
      const event = JSON.parse(body) as { id: string; type: string; organizationId: string };

      // Recording the event and applying it succeed or fail together.
      await db.transaction(async (tx) => {
        const [fresh] = await tx.insert(billingEvents).values({ id: event.id }).onConflictDoNothing().returning();
        if (fresh && event.type === "checkout.completed") {
          await tx.update(organizations).set({ plan: "pro" }).where(eq(organizations.id, event.organizationId));
        }
      });
      return { received: true };
    });
  });
}
