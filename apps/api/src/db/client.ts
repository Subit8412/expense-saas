import { drizzle } from "drizzle-orm/node-postgres";

// CI has no .env file; variables that are already set are never overwritten.
try { process.loadEnvFile(); } catch {}
if (!process.env.JWT_SECRET) throw new Error("JWT_SECRET is missing");

export const db = drizzle(process.env.DATABASE_URL!);
