import { drizzle } from "drizzle-orm/node-postgres";

process.loadEnvFile();
if (!process.env.JWT_SECRET) throw new Error("JWT_SECRET is missing in .env");

export const db = drizzle(process.env.DATABASE_URL!);
