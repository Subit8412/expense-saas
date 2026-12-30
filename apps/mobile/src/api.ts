import Constants from "expo-constants";
import * as SecureStore from "expo-secure-store";

// The API runs on the same computer as the Expo dev server.
const API = `http://${Constants.expoConfig?.hostUri?.split(":")[0]}:3000`;
let accessToken = "";
let pending: Promise<boolean> | null = null;

async function send(path: string, method: string, body?: unknown) {
  const headers: Record<string, string> = {};
  if (accessToken) headers.Authorization = `Bearer ${accessToken}`;
  if (body) headers["Content-Type"] = "application/json";
  try {
    return await fetch(API + path, { method, headers, body: body ? JSON.stringify(body) : undefined });
  } catch {
    throw new Error(`Can't reach the server at ${API}.`);
  }
}

async function save(tokens: { accessToken: string; refreshToken: string }) {
  accessToken = tokens.accessToken;
  await SecureStore.setItemAsync("refreshToken", tokens.refreshToken);
}

export async function signOut() {
  const refreshToken = await SecureStore.getItemAsync("refreshToken");
  accessToken = "";
  await SecureStore.deleteItemAsync("refreshToken");
  if (refreshToken) await send("/auth/logout", "POST", { refreshToken }).catch(() => {});
}

// One refresh at a time: a refresh token works only once.
export function refresh() {
  pending ??= (async () => {
    const refreshToken = await SecureStore.getItemAsync("refreshToken");
    if (!refreshToken) return false;
    const res = await send("/auth/refresh", "POST", { refreshToken });
    if (res.status === 401) await SecureStore.deleteItemAsync("refreshToken");
    if (!res.ok) return false;
    await save(await res.json());
    return true;
  })().finally(() => (pending = null));
  return pending;
}

export async function signIn(email: string, password: string) {
  const res = await send("/auth/login", "POST", { email, password });
  if (!res.ok) throw new Error("Wrong email or password.");
  await save(await res.json());
}

export async function api<T>(path: string, method = "GET", body?: unknown): Promise<T> {
  let res = await send(path, method, body);
  if (res.status === 401 && (await refresh())) res = await send(path, method, body);
  if (res.status === 402) throw new Error("Free scan limit reached. Ask your admin to upgrade."); if (!res.ok) throw new Error("Request failed. Pull to refresh, or sign in again.");
  return res.json();
}
