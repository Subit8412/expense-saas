import { useEffect, useState } from "react";
import { api } from "./api";

export default function Billing() {
  const [info, setInfo] = useState<{ plan: string; used: number; limit: number }>();
  const [error, setError] = useState("");
  useEffect(() => { api<typeof info>("/billing").then(setInfo).catch((e) => setError(e.message)); }, []);
  const upgrade = () =>
    api<{ url: string }>("/billing/checkout", "POST")
      .then((r) => window.location.assign(r.url))
      .catch((e) => setError(e.message));

  return (
    <div className="mt-3 flex flex-wrap items-center gap-3 text-sm">
      {info && (info.plan === "pro"
        ? <span className="font-bold text-green">Pro plan: unlimited receipt scans</span>
        : <>
            <span>Free plan: {info.used} of {info.limit} receipt scans used this month</span>
            <button className="border border-rule px-3 py-1 rounded-sm" onClick={upgrade}>Upgrade to Pro (test)</button>
          </>)}
      <span role="alert" className="text-red">{error}</span>
    </div>
  );
}
