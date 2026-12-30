import { useCallback, useEffect, useState, type FormEvent } from "react";
import { expenseStatuses, type ExpenseStatus, type Role } from "@repo/shared";
import { api, login, logout, refresh } from "./api"; import Analytics from "./Analytics"; import Billing from "./Billing";

type Me = { userId: string; role: Role };
type Expense = { id: string; submitterId: string; vendor: string; amountMinor: number; currency: string; spentOn: string; status: ExpenseStatus; receiptKey: string | null; ocrResult: { amount: number | null } | null };
type Log = { id: string; text: string; createdAt: string };

function money(minor: number, currency: string) {
  const f = new Intl.NumberFormat("en-US", { style: "currency", currency });
  return f.format(minor / 10 ** (f.resolvedOptions().maximumFractionDigits ?? 2));
}
const stamp: Record<ExpenseStatus, string> = {
  draft: "text-slate-500", submitted: "text-amber-700", approved: "text-green",
  rejected: "text-red", reimbursed: "text-sky-800",
};
const primary = "bg-green text-white px-3 py-1.5 rounded-sm font-medium";
const plain = "border border-rule px-3 py-1.5 rounded-sm";
async function openReceipt(id: string) {
  const tab = window.open(); // opened first so the browser does not block it
  const { url } = await api<{ url: string }>(`/expenses/${id}/receipt-url`);
  if (tab) tab.location.href = url;
}

export default function App() {
  const [me, setMe] = useState<Me | null>();
  const [error, setError] = useState("");
  const loadMe = () => api<Me>("/me").then(setMe);

  useEffect(() => {
    refresh().then((ok) => (ok ? loadMe() : setMe(null))).catch(() => setMe(null));
  }, []);

  async function signIn(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const data = new FormData(e.currentTarget);
    try {
      await login(String(data.get("email")), String(data.get("password")));
      setError("");
      await loadMe();
    } catch (err) {
      setError((err as Error).message);
    }
  }

  if (me === undefined) return <p className="p-8">Loading...</p>;
  if (!me)
    return (
      <form onSubmit={signIn} className="mx-auto mt-24 flex max-w-xs flex-col gap-3 px-4">
        <h1 className="text-2xl font-bold">Sign in to expenses</h1>
        <input name="email" type="email" placeholder="Email" aria-label="Email" required />
        <input name="password" type="password" placeholder="Password" aria-label="Password" required />
        <button className={primary}>Sign in</button>
        <p role="alert" className="text-red">{error}</p>
      </form>
    );
  return <Dashboard me={me} onSignOut={() => logout().then(() => setMe(null))} />;
}

function Dashboard({ me, onSignOut }: { me: Me; onSignOut: () => void }) {
  const reviewer = me.role !== "employee";
  const [view, setView] = useState<"expenses" | "audit" | "reports">("expenses");
  const [status, setStatus] = useState("");
  const [items, setItems] = useState<Expense[]>([]);
  const [logs, setLogs] = useState<Log[]>([]);
  const [people, setPeople] = useState<Record<string, string>>({});
  const [error, setError] = useState("");

  const load = useCallback(async () => {
    try {
      if (view === "audit") setLogs((await api<{ items: Log[] }>("/activity")).items);
      else setItems((await api<{ items: Expense[] }>(`/expenses${status ? `?status=${status}` : ""}`)).items);
    } catch (err) {
      setError((err as Error).message);
    }
  }, [view, status]);

  useEffect(() => { load(); }, [load]);
  useEffect(() => {
    if (reviewer)
      api<{ items: { id: string; email: string }[] }>("/members")
        .then((r) => setPeople(Object.fromEntries(r.items.map((m) => [m.id, m.email]))))
        .catch((err) => setError(err.message));
  }, [reviewer]);

  async function act(id: string, step: string) {
    setError("");
    try { await api(`/expenses/${id}/${step}`, "POST"); }
    catch (err) { setError((err as Error).message); }
    await load();
  }
  const who = (id: string) => (id === me.userId ? "You" : people[id] ?? "Unknown");

  function actions(x: Expense) {
    const own = x.submitterId === me.userId;
    const button = (step: string, label: string, style = primary) => (
      <button className={style} onClick={() => act(x.id, step)}>{label}</button>
    );
    if (own && x.status === "draft") return button("submit", "Submit");
    if (!reviewer || own) return null;
    if (x.status === "submitted") return <div className="flex gap-2">{button("approve", "Approve")}{button("reject", "Reject", plain)}</div>;
    if (x.status === "approved") return button("reimburse", "Mark reimbursed");
    return null;
  }

  return (
    <div className="mx-auto max-w-5xl px-4 py-6">
      <header className="flex flex-wrap items-center gap-4 border-b-2 border-ink pb-3">
        <h1 className="mr-auto text-2xl font-bold">{view === "audit" ? "Audit log" : view === "reports" ? "Reports" : "Expenses"}</h1>
        {reviewer && (
          <button className={plain} onClick={() => setView(view === "audit" ? "expenses" : "audit")}>
            {view === "audit" ? "Show expenses" : "Show audit log"}
          </button>
        )}
        {reviewer && <button className={plain} onClick={() => setView(view === "reports" ? "expenses" : "reports")}>{view === "reports" ? "Show expenses" : "Reports"}</button>} <button className={plain} onClick={onSignOut}>Sign out</button>
      </header>{me.role === "admin" && <Billing />}
      <p role="alert" className="text-red">{error}</p>

      {view === "reports" ? <Analytics /> : view === "audit" ? (
        <ul>
          {logs.map((l) => (
            <li key={l.id} className="border-b border-rule py-3">
              {l.text}, {new Date(l.createdAt).toLocaleString()}
            </li>
          ))}
        </ul>
      ) : (
        <>
          <select className="my-4" aria-label="Filter by status" value={status} onChange={(e) => setStatus(e.target.value)}>
            <option value="">All statuses</option>
            {expenseStatuses.map((s) => <option key={s}>{s}</option>)}
          </select>
          <div className="overflow-x-auto">
            <table className="w-full tabular-nums">
              <thead><tr><th>Date</th><th>Vendor</th><th>Submitted by</th><th className="!text-right">Amount</th><th>Status</th><th>Action</th></tr></thead>
              <tbody>
                {items.map((x) => (
                  <tr key={x.id}>
                    <td>{x.spentOn}</td>
                    <td className="font-medium">{x.vendor}{x.receiptKey && <button className="block text-sm text-green underline" onClick={() => openReceipt(x.id)}>View receipt</button>}</td>
                    <td>{who(x.submitterId)}</td>
                    <td className="!text-right font-bold">{money(x.amountMinor, x.currency)}{x.ocrResult?.amount != null && Math.round(x.ocrResult.amount * 100) !== x.amountMinor && <span className="block text-sm text-red">Receipt reads {x.ocrResult.amount}</span>}</td>
                    <td><span className={`inline-block -rotate-2 border-2 border-current px-2 text-sm font-bold ${stamp[x.status]}`}>{x.status}</span></td>
                    <td>{actions(x)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {!items.length && <p className="py-6">No expenses match this filter.</p>}
        </>
      )}
    </div>
  );
}
