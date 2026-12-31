import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    globalSetup: "./test/setup.ts",
    // A separate database, so tests never touch your demo data.
    env: {
      DATABASE_URL: "postgres://postgres:postgres@localhost:5433/expense_test",
      JWT_SECRET: "test-only-jwt-secret-0123456789abcdef",
      MOCKPAY_WEBHOOK_SECRET: "test-only-webhook-secret",
    },
  },
});
