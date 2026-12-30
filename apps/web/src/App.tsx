import { useEffect, useState } from "react";
import { api, logout, refresh } from "./api";
import Analytics from "./Analytics";
import Billing from "./Billing";
import Expenses, { type Me } from "./Expenses";
import Login from "./Login";

function Activity() {
  const [logs, setLogs] = useState<{ id: string; text: string; createdAt: string }[]>();
  const [error, setError] = useState("");
  useEffect(() => { api<{ items: NonNullable<typeof logs> }>("/activity").then((r) => setLogs(r.items)).catch((e) => setError(e.message)); }, []);
  if (!logs) return <p className="text-muted">{error || "Loading activity..."}</p>;
  return (
    <ol className="border-t border-rule">
      {logs.map((l) => (
        <li key={l.id} className="flex flex-wrap justify-between gap-2 border-b border-rule py-3">
          <span>{l.text}</span><time className="text-sm text-muted">{new Date(l.createdAt).toLocaleString()}</time>
        </li>
      ))}
      {!logs.length && <li className="py-6 text-muted">Nothing has happened yet.</li>}
    </ol>
  );
}

const pages = { expenses: "Expenses", reports: "Reports", activity: "Activity" };

export default function App() {
  const [me, setMe] = useState<Me | null>();
  const [page, setPage] = useState<keyof typeof pages>("expenses");
  const loadMe = () => api<Me>("/me").then(setMe);
  useEffect(() => { refresh().then((ok) => (ok ? loadMe() : setMe(null))).catch(() => setMe(null)); }, []);

  if (me === undefined) return <p className="p-8 text-muted">Loading...</p>;
  if (!me) return <Login onDone={loadMe} />;

  const links = (Object.keys(pages) as (keyof typeof pages)[]).filter((p) => p === "expenses" || me.role !== "employee");
  return (
    <div className="min-h-dvh md:flex">
      <nav className="flex flex-wrap items-center gap-1 bg-ink p-3 text-white md:w-56 md:flex-col md:items-stretch md:p-4">
        <strong className="mr-4 px-3 py-2 text-lg">Expenses</strong>
        {links.map((p) => (
          <button key={p} aria-current={page === p ? "page" : undefined} onClick={() => setPage(p)}
            className={`rounded-md px-3 py-2 text-left ${page === p ? "bg-white/15 font-semibold" : "text-white/70 hover:bg-white/10"}`}>{pages[p]}</button>
        ))}
        <button className="ml-auto px-3 py-2 text-left text-white/70 hover:text-white md:ml-0 md:mt-auto" onClick={() => logout().then(() => { setMe(null); setPage("expenses"); })}>Sign out</button>
      </nav>
      <main className="mx-auto w-full max-w-5xl p-4 md:p-8">
        <header className="mb-5">
          <h1 className="text-3xl font-semibold">{pages[page]}</h1>
          {me.role === "admin" && <Billing />}
        </header>
        {page === "expenses" ? <Expenses me={me} /> : page === "reports" ? <Analytics /> : <Activity />}
      </main>
    </div>
  );
}
