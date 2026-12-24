// apps/api/src/server.ts
import Fastify from "fastify";
import { createExpenseSchema } from "@repo/shared";

const app = Fastify({ logger: true });

app.get("/health", async () => ({ ok: true }));

app.post("/expenses", async (req, reply) => {
  const result = createExpenseSchema.safeParse(req.body);
  if (!result.success) return reply.code(400).send(result.error.issues);
  return reply.code(201).send(result.data); // saved to the DB in step 2
});

await app.listen({ port: 3000, host: "0.0.0.0" });