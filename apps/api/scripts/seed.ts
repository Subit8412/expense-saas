// Creates demo accounts and expenses for local use: pnpm --filter api seed
import { buildApp } from "../src/app.js";

const app = await buildApp();
const password = "Password123!";

async function post(url: string, payload?: object, token?: string) {
  const res = await app.inject({
    method: "POST", url, payload,
    headers: token ? { authorization: `Bearer ${token}` } : {},
  });
  if (res.statusCode >= 300) throw new Error(`${url} failed: ${res.statusCode} ${res.body}`);
  return res.json();
}

const signup = await app.inject({
  method: "POST", url: "/auth/signup",
  payload: { organizationName: "Demo Co", email: "admin@demo.test", password },
});

if (signup.statusCode === 409) {
  console.log("Demo accounts already exist. Nothing to do.");
  process.exit(0);
}
if (signup.statusCode !== 201) throw new Error(signup.body);

const admin = signup.json().accessToken;
for (const role of ["manager", "employee"]) {
  await post("/members", { email: `${role}@demo.test`, password, role }, admin);
}
const login = async (who: string) => (await post("/auth/login", { email: `${who}@demo.test`, password })).accessToken;
const employee = await login("employee");
const manager = await login("manager");

const rows = [
  ["Buddha Air", "travel", 1250000, "2026-10-12", true],
  ["Himalayan Java", "meals", 89000, "2026-10-20", true],
  ["Pathao", "travel", 45000, "2026-11-03", true],
  ["Daraz", "office", 320000, "2026-11-18", true],
  ["GitHub", "software", 210000, "2026-12-02", false],
  ["Roadhouse Cafe", "meals", 165000, "2026-12-15", false],
] as const;

for (const [vendor, category, amountMinor, spentOn, approve] of rows) {
  const { id } = await post("/expenses", { vendor, category, amountMinor, spentOn, currency: "NPR" }, employee);
  await post(`/expenses/${id}/submit`, undefined, employee);
  if (approve) await post(`/expenses/${id}/approve`, undefined, manager);
}

console.log("Demo data created.");
process.exit(0);
