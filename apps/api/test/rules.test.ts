import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { buildApp } from "../src/app.js";

let app: Awaited<ReturnType<typeof buildApp>>;
beforeAll(async () => { app = await buildApp(); });
afterAll(async () => { await app.close(); });

const password = "Password123!";
const email = () => `${randomUUID()}@test.com`;
const sample = { vendor: "Cafe", amountMinor: 4500, currency: "USD", spentOn: "2026-12-20" };

const call = (method: "GET" | "POST", url: string, token?: string, payload?: object) =>
  app.inject({ method, url, payload, headers: token ? { authorization: `Bearer ${token}` } : {} });

async function newOrganization() {
  const res = await call("POST", "/auth/signup", undefined, { organizationName: "Acme", email: email(), password });
  return res.json() as { accessToken: string; refreshToken: string };
}

async function newMember(admin: string, role: "manager" | "employee") {
  const address = email();
  await call("POST", "/members", admin, { email: address, password, role });
  return (await call("POST", "/auth/login", undefined, { email: address, password })).json().accessToken as string;
}

async function submittedExpense(token: string) {
  const { id } = (await call("POST", "/expenses", token, sample)).json();
  await call("POST", `/expenses/${id}/submit`, token);
  return id as string;
}

describe("tenant isolation", () => {
  it("hides an expense from another organization", async () => {
    const mine = await newOrganization();
    const other = await newOrganization();
    const id = await submittedExpense(mine.accessToken);

    expect((await call("GET", `/expenses/${id}`, other.accessToken)).statusCode).toBe(404);
    expect((await call("POST", `/expenses/${id}/approve`, other.accessToken)).statusCode).toBe(404);
    expect((await call("GET", "/expenses", other.accessToken)).json().items).toEqual([]);
  });
});

describe("approval rules", () => {
  it("lets only a different reviewer approve, and only once", async () => {
    const { accessToken: admin } = await newOrganization();
    const employee = await newMember(admin, "employee");
    const manager = await newMember(admin, "manager");
    const id = await submittedExpense(employee);
    const approve = (token: string, expense = id) => call("POST", `/expenses/${expense}/approve`, token);

    expect((await approve(employee)).statusCode).toBe(403);
    expect((await approve(manager, await submittedExpense(manager))).statusCode).toBe(403);
    expect((await approve(manager)).statusCode).toBe(200);
    expect((await approve(manager)).statusCode).toBe(409);
  });
});

describe("refresh tokens", () => {
  it("revokes the whole session when a token is reused", async () => {
    const { refreshToken } = await newOrganization();
    const refresh = (token: string) => call("POST", "/auth/refresh", undefined, { refreshToken: token });

    const first = await refresh(refreshToken);
    expect(first.statusCode).toBe(200);
    expect((await refresh(refreshToken)).statusCode).toBe(401);
    expect((await refresh(first.json().refreshToken)).statusCode).toBe(401);
  });
});

describe("billing webhook", () => {
  it("rejects a forged signature", async () => {
    const res = await app.inject({
      method: "POST", url: "/billing/webhook",
      headers: { "content-type": "application/json", "mockpay-signature": `t=1,v1=${"0".repeat(64)}` },
      payload: JSON.stringify({ id: "evt_forged", type: "checkout.completed" }),
    });
    expect(res.statusCode).toBe(401);
  });
});

describe("login rate limit", () => {
  it("blocks the eleventh attempt from one address", async () => {
    const attempt = () => app.inject({
      method: "POST", url: "/auth/login", remoteAddress: "10.0.0.9",
      payload: { email: "nobody@test.com", password },
    });
    for (let i = 0; i < 10; i++) expect((await attempt()).statusCode).toBe(401);
    expect((await attempt()).statusCode).toBe(429);
  });
});
