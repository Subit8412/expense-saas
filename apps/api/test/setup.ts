import { drizzle } from "drizzle-orm/node-postgres";
import { migrate } from "drizzle-orm/node-postgres/migrator";
import pg from "pg";

const server = "postgres://postgres:postgres@localhost:5433";

export default async function setup() {
  const admin = new pg.Client(`${server}/postgres`);
  await admin.connect();
  const found = await admin.query("select 1 from pg_database where datname = 'expense_test'");
  if (!found.rowCount) await admin.query("create database expense_test");
  await admin.end();

  const db = drizzle(`${server}/expense_test`);
  await migrate(db, { migrationsFolder: "drizzle" });
  await db.$client.end();
}
