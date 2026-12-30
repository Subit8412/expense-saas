import { pgTable, pgEnum, uuid, text, integer, date, timestamp, primaryKey, foreignKey, jsonb } from "drizzle-orm/pg-core";

export const role = pgEnum("role", ["admin", "manager", "employee"]);
export const status = pgEnum("expense_status", ["draft", "submitted", "approved", "rejected", "reimbursed"]);

const id = () => uuid().primaryKey().defaultRandom();
const createdAt = () => timestamp("created_at", { withTimezone: true }).notNull().defaultNow();

export const organizations = pgTable("organizations", {
  id: id(),
  name: text().notNull(), plan: text().notNull().default("free"),
  createdAt: createdAt(),
});

export const users = pgTable("users", {
  id: id(),
  email: text().notNull().unique(),
  passwordHash: text("password_hash").notNull(),
  createdAt: createdAt(),
});

export const memberships = pgTable("memberships", {
  organizationId: uuid("organization_id").notNull().references(() => organizations.id),
  userId: uuid("user_id").notNull().references(() => users.id),
  role: role().notNull(),
}, (t) => [primaryKey({ columns: [t.organizationId, t.userId] })]);

export const expenses = pgTable("expenses", {
  id: id(),
  organizationId: uuid("organization_id").notNull(),
  submitterId: uuid("submitter_id").notNull(),
  vendor: text().notNull(),
  amountMinor: integer("amount_minor").notNull(),
  currency: text().notNull(),
  spentOn: date("spent_on").notNull(),
  status: status().notNull().default("draft"), category: text().notNull().default("other"), receiptKey: text("receipt_key"), ocrStatus: text("ocr_status"), ocrResult: jsonb("ocr_result"),
  createdAt: createdAt(),
}, (t) => [
  // the submitter must belong to this organization
  foreignKey({
    columns: [t.organizationId, t.submitterId],
    foreignColumns: [memberships.organizationId, memberships.userId],
  }),
]);

export const auditLogs = pgTable("audit_logs", {
  id: id(),
  organizationId: uuid("organization_id").notNull().references(() => organizations.id),
  actorId: uuid("actor_id").notNull().references(() => users.id),
  action: text().notNull(),
  expenseId: uuid("expense_id").references(() => expenses.id),
  createdAt: createdAt(),
});

export const refreshTokens = pgTable("refresh_tokens", {
  id: id(),
  userId: uuid("user_id").notNull().references(() => users.id),
  organizationId: uuid("organization_id").notNull().references(() => organizations.id),
  familyId: uuid("family_id").notNull(),
  tokenHash: text("token_hash").notNull().unique(),
  expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
  usedAt: timestamp("used_at", { withTimezone: true }),
  revokedAt: timestamp("revoked_at", { withTimezone: true }),
  createdAt: createdAt(),
});
export const billingEvents = pgTable("billing_events", { id: text().primaryKey(), createdAt: createdAt() });
