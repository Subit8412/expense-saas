import type { FastifyInstance } from "fastify";
import { and, eq, isNull } from "drizzle-orm";
import { addMemberSchema, loginSchema, refreshSchema, signupSchema } from "@repo/shared";
import { db } from "../db/client.js";
import { memberships, organizations, refreshTokens, users } from "../db/schema.js";
import { hashPassword, verifyPassword } from "./password.js";
import { issueTokens, sha256 } from "./tokens.js";
import { requireAuth, requireRole } from "./guards.js";

const dummyHash = await hashPassword("not-a-real-password");

export async function authRoutes(app: FastifyInstance) { const limited = { config: { rateLimit: { max: 10, timeWindow: "1 minute" } } };
  app.post("/auth/signup", limited, async (req, reply) => {
    const body = signupSchema.safeParse(req.body);
    if (!body.success) return reply.code(400).send(body.error.issues);
    const passwordHash = await hashPassword(body.data.password);

    const tokens = await db.transaction(async (tx) => {
      const [user] = await tx.insert(users)
        .values({ email: body.data.email.toLowerCase(), passwordHash })
        .onConflictDoNothing().returning();
      if (!user) return null;
      const [org] = await tx.insert(organizations)
        .values({ name: body.data.organizationName }).returning();
      await tx.insert(memberships).values({ organizationId: org.id, userId: user.id, role: "admin" });
      return issueTokens(tx, user.id, org.id);
    });

    if (!tokens) return reply.code(409).send({ error: "Email already registered" });
    return reply.code(201).send(tokens);
  });

  app.post("/auth/login", limited, async (req, reply) => {
    const body = loginSchema.safeParse(req.body);
    if (!body.success) return reply.code(400).send(body.error.issues);

    const [user] = await db.select().from(users).where(eq(users.email, body.data.email.toLowerCase()));
    const valid = await verifyPassword(body.data.password, user?.passwordHash ?? dummyHash);
    if (!user || !valid) return reply.code(401).send({ error: "Wrong email or password" });

    const [member] = await db.select().from(memberships).where(eq(memberships.userId, user.id));
    return issueTokens(db, user.id, member.organizationId);
  });

  // Each refresh token works once. Using it again revokes the whole login session.
  app.post("/auth/refresh", async (req, reply) => {
    const body = refreshSchema.safeParse(req.body);
    if (!body.success) return reply.code(400).send(body.error.issues);

    const tokens = await db.transaction(async (tx) => {
      const [row] = await tx.select().from(refreshTokens)
        .where(eq(refreshTokens.tokenHash, sha256(body.data.refreshToken)));
      if (!row || row.revokedAt || row.expiresAt < new Date()) return null;

      const [claimed] = await tx.update(refreshTokens).set({ usedAt: new Date() })
        .where(and(eq(refreshTokens.id, row.id), isNull(refreshTokens.usedAt)))
        .returning();
      if (!claimed) {
        await tx.update(refreshTokens).set({ revokedAt: new Date() })
          .where(eq(refreshTokens.familyId, row.familyId));
        return null;
      }
      return issueTokens(tx, row.userId, row.organizationId, row.familyId);
    });

    if (!tokens) return reply.code(401).send({ error: "Please sign in again" });
    return tokens;
  });

  app.post("/auth/logout", async (req, reply) => {
    const body = refreshSchema.safeParse(req.body);
    if (!body.success) return reply.code(400).send(body.error.issues);
    const [row] = await db.select().from(refreshTokens)
      .where(eq(refreshTokens.tokenHash, sha256(body.data.refreshToken)));
    if (row) {
      await db.update(refreshTokens).set({ revokedAt: new Date() })
        .where(eq(refreshTokens.familyId, row.familyId));
    }
    return reply.code(204).send();
  });

  app.get("/me", { preHandler: requireAuth }, async (req) => req.auth);

  app.post("/members", { preHandler: [requireAuth, requireRole("admin")] }, async (req, reply) => {
    const body = addMemberSchema.safeParse(req.body);
    if (!body.success) return reply.code(400).send(body.error.issues);
    const passwordHash = await hashPassword(body.data.password);

    const user = await db.transaction(async (tx) => {
      const [created] = await tx.insert(users)
        .values({ email: body.data.email.toLowerCase(), passwordHash })
        .onConflictDoNothing().returning();
      if (!created) return null;
      await tx.insert(memberships)
        .values({ organizationId: req.auth.organizationId, userId: created.id, role: body.data.role });
      return created;
    });

    if (!user) return reply.code(409).send({ error: "Email already registered" });
    return reply.code(201).send({ id: user.id, email: user.email, role: body.data.role });
  });
}
