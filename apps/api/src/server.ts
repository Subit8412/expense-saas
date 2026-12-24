import Fastify from "fastify";
import { authRoutes } from "./auth/routes.js";
import { expenseRoutes } from "./expenses/routes.js";

const app = Fastify({ logger: true });

app.get("/health", async () => ({ ok: true }));
await app.register(authRoutes);
await app.register(expenseRoutes);

await app.listen({ port: 3000, host: "0.0.0.0" });
