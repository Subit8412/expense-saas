import { useEffect, useState } from "react";
import { categories } from "@repo/shared";
import { api, downloadCsv } from "./api";

type Row = { month: string; category: string; currency: string; total: number };
const colors: Record<string, string> = {
  travel: "#0e5e4c", meals: "#b45309", software: "#1d4e89", office: "#7a3e65", other: "#64748b",
};

export default function Analytics() {
  const [filter, setFilter] = useState({ from: "", to: "", category: "" });
  const [currency, setCurrency] = useState("NPR");
  const [rows, setRows] = useState<Row[]>([]);
  const [error, setError] = useState("");
  const query = new URLSearchParams(Object.entries(filter).filter(([, v]) => v)).toString();

  useEffect(() => {
    setError("");
    api<{ items: Row[] }>(`/analytics?${query}`).then((r) => setRows(r.items)).catch((e) => setError(e.message));
  }, [query]);

  const shown = rows.filter((r) => r.currency === currency);
  const months = [...new Set(shown.map((r) => r.month))];
  const sum = (list: Row[]) => list.reduce((total, r) => total + r.total, 0);
  const largest = Math.max(1, ...months.map((m) => sum(shown.filter((r) => r.month === m))));
  const money = (minor: number) => new Intl.NumberFormat("en-US", { style: "currency", currency }).format(minor / 100);

  return (
    <section className="py-4">
      <div className="flex flex-wrap items-end gap-3">
        <label>From <input type="date" value={filter.from} onChange={(e) => setFilter({ ...filter, from: e.target.value })} /></label>
        <label>To <input type="date" value={filter.to} onChange={(e) => setFilter({ ...filter, to: e.target.value })} /></label>
        <select aria-label="Category" value={filter.category} onChange={(e) => setFilter({ ...filter, category: e.target.value })}>
          <option value="">All categories</option>
          {categories.map((c) => <option key={c}>{c}</option>)}
        </select>
        <select aria-label="Currency" value={currency} onChange={(e) => setCurrency(e.target.value)}>
          <option>NPR</option><option>USD</option>
        </select>
        <button className="bg-green text-white px-3 py-2 rounded-sm font-medium" onClick={() => downloadCsv(query).catch((e) => setError(e.message))}>Export CSV</button>
      </div>
      <p role="alert" className="text-red">{error}</p>
      <h2 className="mt-4 text-lg font-bold">Approved spend by month: {money(sum(shown))}</h2>
      <ul className="my-3 flex flex-wrap gap-4 text-sm">
        {categories.map((c) => <li key={c} className="capitalize"><span className="mr-1 inline-block h-3 w-3" style={{ background: colors[c] }} />{c}</li>)}
      </ul>
      {months.map((m) => {
        const list = shown.filter((r) => r.month === m);
        return (
          <div key={m} className="my-3">
            <div className="flex justify-between"><span>{m}</span><strong>{money(sum(list))}</strong></div>
            <div className="flex h-6 bg-rule/40">
              {list.map((r) => (
                <div key={r.category} title={`${r.category}: ${money(r.total)}`} style={{ width: `${(r.total / largest) * 100}%`, background: colors[r.category] }} />
              ))}
            </div>
          </div>
        );
      })}
      {!months.length && <p>No approved {currency} expenses match these filters.</p>}
    </section>
  );
}
