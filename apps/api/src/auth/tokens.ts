import { createHash, randomBytes, randomUUID } from "node:crypto";
import { and, eq } from "drizzle-orm";
import { SignJWT, jwtVerify } from "jose";
import type { Role } from "@repo/shared";
import { db } from "../db/client.js";
import { memberships, refreshTokens } from "../db/schema.js";

const secret = () => new TextEncoder().encode(process.env.JWT_SECRET);
export const sha256 = (value: string) => createHash("sha256").update(value).digest("hex");

export type Auth = { userId: string; organizationId: string; role: Role };
type Executor = Pick<typeof db, "select" | "insert">;

export async function issueTokens(tx: Executor, userId: string, organizationId: string, familyId: string = randomUUID()) {
  const [member] = await tx.select().from(memberships)
    .where(and(eq(memberships.userId, userId), eq(memberships.organizationId, organizationId)));
  if (!member) return null;

  const accessToken = await new SignJWT({ org: organizationId, role: member.role })
    .setProtectedHeader({ alg: "HS256" })
    .setSubject(userId)
    .setIssuedAt()
    .setExpirationTime("15m")
    .sign(secret());

  const refreshToken = randomBytes(32).toString("base64url");
  await tx.insert(refreshTokens).values({
    userId,
    organizationId,
    familyId,
    tokenHash: sha256(refreshToken),
    expiresAt: new Date(Date.now() + 30 * 24 * 60 * 60 * 1000),
  });
  return { accessToken, refreshToken };
}

export async function verifyAccessToken(token: string): Promise<Auth> {
  const { payload } = await jwtVerify(token, secret(), { algorithms: ["HS256"] });
  return { userId: payload.sub!, organizationId: payload.org as string, role: payload.role as Role };
}
