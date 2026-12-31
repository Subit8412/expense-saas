import type { FastifyInstance } from "fastify";
import { eq } from "drizzle-orm";
import { db } from "./db/client.js";
import { memberships, users } from "./db/schema.js";
import { requireAuth, requireRole } from "./auth/guards.js";

// Browser sessions: the refresh token lives in an httpOnly cookie, never in page scripts.
export async function webRoutes(app: FastifyInstance) {
  const cookie = {
    path: "/api/auth/web",
    httpOnly: true,
    sameSite: "strict" as const,
    secure: process.env.NODE_ENV === "production",
    maxAge: 30 * 24 * 60 * 60,
  };

  for (const name of ["login", "refresh", "logout"]) {
    app.post(`/auth/web/${name}`, async (req, reply) => {
      const payload = name === "login" ? (req.body as object) : { refreshToken: req.cookies.rt ?? "" };
      const res = await app.inject({ method: "POST", url: `/auth/${name}`, remoteAddress: req.ip, payload });
      if (name === "logout" || res.statusCode !== 200) {
        if (name !== "login") reply.clearCookie("rt", cookie);
        return reply.code(name === "logout" ? 204 : res.statusCode).send();
      }
      const { accessToken, refreshToken } = res.json();
      return reply.setCookie("rt", refreshToken, cookie).send({ accessToken });
    });
  }

  app.get("/members", { preHandler: [requireAuth, requireRole("manager", "admin")] }, async (req) => ({
    items: await db.select({ id: users.id, email: users.email }).from(memberships)
      .innerJoin(users, eq(users.id, memberships.userId))
      .where(eq(memberships.organizationId, req.auth.organizationId)),
  }));
}
