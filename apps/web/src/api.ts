let token = "";
let pending: Promise<boolean> | null = null;

const post = (path: string, body?: unknown) =>
  fetch(`/api${path}`, {
    method: "POST",
    headers: body ? { "Content-Type": "application/json" } : {},
    body: body ? JSON.stringify(body) : undefined,
  });

// Only one refresh at a time (even across tabs): a reused refresh token ends the session.
export function refresh() {
  pending ??= navigator.locks
    .request("refresh", async () => {
      const res = await post("/auth/web/refresh");
      token = res.ok ? (await res.json()).accessToken : "";
      return res.ok;
    })
    .finally(() => (pending = null));
  return pending;
}

export async function login(email: string, password: string) {
  const res = await post("/auth/web/login", { email, password });
  if (!res.ok) throw new Error(res.status === 429 ? "Too many attempts. Wait a minute." : res.status === 401 ? "Wrong email or password." : "Can't reach the server. Try again shortly.");
  token = (await res.json()).accessToken;
}

export async function logout() {
  await post("/auth/web/logout");
  token = "";
}

export async function api<T>(path: string, method = "GET", retry = true): Promise<T> {
  const res = await fetch(`/api${path}`, { method, headers: { Authorization: `Bearer ${token}` } });
  if (res.status === 401 && retry && (await refresh())) return api<T>(path, method, false);
  if (!res.ok) throw new Error((await res.json().catch(() => null))?.error ?? "Request failed. Try again.");
  return res.json();
}

export async function downloadCsv(query: string) {
  await api("/me"); // refreshes the access token if it expired
  const res = await fetch(`/api/expenses/export.csv?${query}`, { headers: { Authorization: `Bearer ${token}` } });
  if (!res.ok) throw new Error("Export failed.");
  const link = document.createElement("a");
  link.href = URL.createObjectURL(await res.blob());
  link.download = "expenses.csv";
  link.click();
  URL.revokeObjectURL(link.href);
}
