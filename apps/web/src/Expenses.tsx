import { useCallback, useEffect, useRef, useState } from "react";
import { expenseStatuses, type ExpenseStatus } from "@repo/shared";
import { api } from "./api";

export type Me = { userId: string; role: "admin" | "manager" | "employee" };
type Expense = {
  id: string; submitterId: string; vendor: string; category: string; amountMinor: number; currency: string;
  spentOn: string; status: ExpenseStatus; receiptKey: string | null; ocrResult: { amount: number | null } | null;
};

const money = (minor: number, currency: string) =>
  new Intl.NumberFormat("en-US", { style: "currency", currency }).format(minor / 100);
const tone: Record<ExpenseStatus, string> = {
  draft: "text-slate-500", submitted: "text-amber-700", approved: "text-green", rejected: "text-red", reimbursed: "text-sky-800",
};
const Stamp = ({ status }: { status: ExpenseStatus }) => (
  <span className={`inline-block -rotate-2 rounded-sm border-2 border-current px-2 text-sm font-bold capitalize ${tone[status]}`}>{status}</span>
);
const mismatch = (x: Expense) =>
  x.ocrResult?.amount != null && Math.round(x.ocrResult.amount * 100) !== x.amountMinor ? x.ocrResult.amount : null;
const done: Record<string, string> = { submit: "submitted", approve: "approved", reject: "rejected", reimburse: "marked reimbursed" };

export default function Expenses({ me }: { me: Me }) {
  const reviewer = me.role !== "employee";
  const [items, setItems] = useState<Expense[]>();
  const [people, setPeople] = useState<Record<string, string>>({});
  const [status, setStatus] = useState<ExpenseStatus | "">("");
  const [search, setSearch] = useState("");
  const [openId, setOpenId] = useState("");
  const [note, setNote] = useState({ text: "", bad: false });
  const [busy, setBusy] = useState("");
  const fail = (e: Error) => setNote({ text: e.message, bad: true });

  const load = useCallback(() => api<{ items: Expense[] }>("/expenses").then((r) => setItems(r.items)).catch(fail), []);
  useEffect(() => {
    load();
    if (reviewer)
      api<{ items: { id: string; email: string }[] }>("/members")
        .then((r) => setPeople(Object.fromEntries(r.items.map((m) => [m.id, m.email])))).catch(fail);
  }, [load, reviewer]);
  useEffect(() => {
    if (!note.text) return;
    const timer = setTimeout(() => setNote({ text: "", bad: false }), 4000);
    return () => clearTimeout(timer);
  }, [note]);

  async function act(x: Expense, step: string) {
    setBusy(x.id);
    try {
      await api(`/expenses/${x.id}/${step}`, "POST");
      setNote({ text: `${x.vendor} ${done[step]}.`, bad: false });
      setOpenId("");
    } catch (e) { fail(e as Error); }
    await load();
    setBusy("");
  }

  const who = (id: string) => (id === me.userId ? "You" : people[id] ?? "Unknown");
  const all = items ?? [];
  const shown = all.filter((x) => (!status || x.status === status) && x.vendor.toLowerCase().includes(search.toLowerCase()));
  const total = (s: ExpenseStatus) => {
    const sums: Record<string, number> = {};
    for (const x of all) if (x.status === s) sums[x.currency] = (sums[x.currency] ?? 0) + x.amountMinor;
    return Object.entries(sums).map(([c, v]) => money(v, c));
  };
  const open = all.find((x) => x.id === openId);

  return (
    <>
      <div className="grid border-y border-rule sm:grid-cols-3 sm:divide-x divide-rule">
        {([["submitted", "Awaiting review"], ["approved", "Ready to pay"], ["reimbursed", "Reimbursed"]] as const).map(([s, label]) => (
          <button key={s} onClick={() => setStatus(s)} className="px-4 py-4 text-left hover:bg-tint">
            <span className="text-sm text-muted">{label}</span>
            {(total(s).length ? total(s) : ["Nothing"]).map((t) => <span key={t} className="block text-xl font-semibold tabular-nums">{t}</span>)}
          </button>
        ))}
      </div>

      <div className="my-4 flex flex-wrap items-center gap-1">
        {(["", ...expenseStatuses] as const).map((s) => (
          <button key={s} aria-pressed={status === s} onClick={() => setStatus(s)}
            className={`rounded-full px-3 py-1 text-sm capitalize ${status === s ? "bg-ink text-white" : "hover:bg-tint"}`}>
            {s || "all"} {s ? all.filter((x) => x.status === s).length : all.length}
          </button>
        ))}
        <input className="ml-auto w-full sm:w-56" type="search" aria-label="Search vendor" placeholder="Search vendor" value={search} onChange={(e) => setSearch(e.target.value)} />
      </div>

      <div className="overflow-x-auto rounded-md border border-rule bg-white">
        <table className="w-full tabular-nums">
          <thead><tr><th>Vendor</th><th className="max-sm:hidden">Date</th>{reviewer && <th className="max-md:hidden">Submitted by</th>}<th className="!text-right">Amount</th><th>Status</th></tr></thead>
          <tbody>
            {shown.map((x) => (
              <tr key={x.id} className="cursor-pointer hover:bg-tint" onClick={() => setOpenId(x.id)}>
                <td><button className="text-left font-semibold">{x.vendor}</button><span className="block text-sm capitalize text-muted">{x.category}{x.receiptKey && ", receipt"}</span></td>
                <td className="max-sm:hidden">{x.spentOn}</td>
                {reviewer && <td className="max-md:hidden">{who(x.submitterId)}</td>}
                <td className="!text-right font-semibold">{money(x.amountMinor, x.currency)}{mismatch(x) != null && <span className="block text-sm font-normal text-red">Check amount</span>}</td>
                <td><Stamp status={x.status} /></td>
              </tr>
            ))}
          </tbody>
        </table>
        {!shown.length && <p className="p-8 text-center text-muted">{items ? "No expenses match. Clear the search or pick another status." : "Loading expenses..."}</p>}
      </div>

      {open && <Detail key={open.id} x={open} by={who(open.submitterId)} own={open.submitterId === me.userId} reviewer={reviewer}
        busy={busy === open.id} onAct={act} onClose={() => setOpenId("")} />}
      <p role="status" className={`fixed bottom-4 right-4 z-10 rounded-md px-4 py-3 text-white shadow-lg ${note.bad ? "bg-red" : "bg-ink"} ${note.text ? "" : "hidden"}`}>{note.text}</p>
    </>
  );
}

function Detail({ x, by, own, reviewer, busy, onAct, onClose }: {
  x: Expense; by: string; own: boolean; reviewer: boolean; busy: boolean;
  onAct: (x: Expense, step: string) => void; onClose: () => void;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const [receipt, setReceipt] = useState("");
  const [confirming, setConfirming] = useState(false);
  const [error, setError] = useState("");
  useEffect(() => {
    if (!ref.current?.open) ref.current?.showModal();
    if (x.receiptKey) api<{ url: string }>(`/expenses/${x.id}/receipt-url`).then((r) => setReceipt(r.url)).catch((e) => setError(e.message));
  }, [x.id, x.receiptKey]);

  const button = (step: string, label: string) => (
    <button disabled={busy} onClick={() => onAct(x, step)} className="flex-1 rounded-md bg-green py-2.5 font-semibold text-white disabled:opacity-60">{label}</button>
  );
  const read = mismatch(x);
  return (
    <dialog ref={ref} onClose={onClose} aria-label={`Expense from ${x.vendor}`}
      className="m-0 ml-auto h-dvh max-h-none w-full max-w-md bg-paper p-6 text-ink">
      <button className="float-right text-sm underline" onClick={onClose}>Close</button>
      <Stamp status={x.status} />
      <h2 className="mt-3 text-2xl font-semibold">{x.vendor}</h2>
      <p className="text-3xl font-bold tabular-nums">{money(x.amountMinor, x.currency)}</p>
      <p className="mt-1 text-muted">{x.spentOn}, <span className="capitalize">{x.category}</span>, submitted by {by}</p>
      {read != null && <p className="mt-3 rounded-md border border-red p-3 text-sm text-red">The receipt reads {read}. Check before approving.</p>}
      <div className="my-4">
        {receipt ? <a href={receipt} target="_blank" rel="noreferrer"><img src={receipt} alt="Receipt" className="max-h-[50dvh] w-full rounded-md border border-rule object-contain" /></a>
          : <p className="rounded-md border border-dashed border-rule p-6 text-center text-muted">{error || (x.receiptKey ? "Loading receipt..." : "No receipt attached.")}</p>}
      </div>
      <div className="flex gap-2">
        {own && x.status === "draft" && button("submit", "Submit expense")}
        {reviewer && !own && x.status === "submitted" && <>
          {button("approve", "Approve")}
          <button disabled={busy} onClick={() => (confirming ? onAct(x, "reject") : setConfirming(true))} className="flex-1 rounded-md border border-red py-2.5 font-semibold text-red">{confirming ? "Confirm rejection" : "Reject"}</button>
        </>}
        {reviewer && !own && x.status === "approved" && button("reimburse", "Mark reimbursed")}
      </div>
      {own && x.status === "submitted" && <p className="text-sm text-muted">Another reviewer has to approve your own expense.</p>}
    </dialog>
  );
}
