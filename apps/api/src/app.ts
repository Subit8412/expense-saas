import Fastify, { type FastifyServerOptions } from "fastify";
import cookie from "@fastify/cookie"; import rateLimit from "@fastify/rate-limit";
import { authRoutes } from "./auth/routes.js";
import { expenseRoutes } from "./expenses/routes.js";
import { webRoutes } from "./web.js";
import { receiptRoutes } from "./receipts.js";
import { ocrRoutes } from "./ocr.js";
import { analyticsRoutes } from "./analytics.js";
import { billingRoutes } from "./billing.js";

// Separate from server.ts so tests can use the app without opening a port.
export async function buildApp(options: FastifyServerOptions = {}) {
  const app = Fastify(options);
  app.get("/health", async () => ({ ok: true }));
  await app.register(cookie); await app.register(rateLimit, { global: false });
  for (const routes of [authRoutes, expenseRoutes, webRoutes, receiptRoutes, ocrRoutes, analyticsRoutes, billingRoutes]) {
    await app.register(routes);
  }
  return app;
}
