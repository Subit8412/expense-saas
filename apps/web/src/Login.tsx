import { useState, type FormEvent } from "react";
import { login } from "./api";

export default function Login({ onDone }: { onDone: () => Promise<unknown> }) {
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  async function submit(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError("");
    try { await login(email, password); await onDone(); }
    catch (err) { setError((err as Error).message); setBusy(false); }
  }

  return (
    <main className="grid min-h-dvh md:grid-cols-2">
      <section className="flex flex-col justify-center bg-ink px-8 py-12 text-white md:px-16">
        <h1 className="max-w-md text-3xl font-semibold leading-tight md:text-5xl">Every receipt, approved and accounted for.</h1>
        <p className="mt-4 max-w-sm text-white/70">Photograph it on your phone. Your manager reviews it here. Each step is recorded.</p>
      </section>
      <form onSubmit={submit} className="m-auto flex w-full max-w-sm flex-col gap-4 px-6 py-10">
        <h2 className="text-2xl font-semibold">Sign in</h2>
        <label className="flex flex-col gap-1 text-sm font-medium">Email
          <input type="email" autoComplete="username" required value={email} onChange={(e) => setEmail(e.target.value)} />
        </label>
        <label className="flex flex-col gap-1 text-sm font-medium">Password
          <input type="password" autoComplete="current-password" required value={password} onChange={(e) => setPassword(e.target.value)} />
        </label>
        <button disabled={busy} className="rounded-md bg-green py-2.5 font-semibold text-white disabled:opacity-60">{busy ? "Signing in..." : "Sign in"}</button>
        <p role="alert" className="text-sm text-red">{error}</p>
        {import.meta.env.DEV && (
          <div className="flex gap-3 text-sm text-muted">Demo:
            {["admin", "manager", "employee"].map((r) => (
              <button type="button" key={r} className="capitalize text-green underline" onClick={() => { setEmail(`${r}@demo.test`); setPassword("Password123!"); }}>{r}</button>
            ))}
          </div>
        )}
      </form>
    </main>
  );
}
