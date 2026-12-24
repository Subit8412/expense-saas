import type { FastifyReply, FastifyRequest } from "fastify";
import type { Role } from "@repo/shared";
import { verifyAccessToken, type Auth } from "./tokens.js";

declare module "fastify" {
  interface FastifyRequest { auth: Auth }
}

export async function requireAuth(req: FastifyRequest, reply: FastifyReply) {
  const token = req.headers.authorization?.replace(/^Bearer /, "");
  try {
    req.auth = await verifyAccessToken(token ?? "");
  } catch {
    return reply.code(401).send({ error: "Not signed in" });
  }
}

export const requireRole = (...roles: Role[]) =>
  async (req: FastifyRequest, reply: FastifyReply) => {
    if (!roles.includes(req.auth.role)) return reply.code(403).send({ error: "Not allowed" });
  };
