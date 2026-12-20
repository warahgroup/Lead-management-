"use client";

/** Calls the app's own API and returns the JSON, or throws an Error with a readable message. */
export async function api<T = Record<string, unknown>>(url: string, method = "GET", body?: unknown): Promise<T> {
  const init: RequestInit = { method, headers: {}, credentials: "same-origin" };
  if (body instanceof FormData) {
    init.body = body;
  } else if (body !== undefined) {
    (init.headers as Record<string, string>)["Content-Type"] = "application/json";
    init.body = JSON.stringify(body);
  }
  let res: Response;
  try {
    res = await fetch(url, init);
  } catch {
    throw new Error("No internet connection. Please check and try again.");
  }
  if (res.status === 401 && !url.startsWith("/api/auth/") && !url.startsWith("/api/shop/password")) {
    window.location.href = url.includes("/admin") ? "/admin/login" : "/login";
    throw new Error("Please log in again.");
  }
  const data = (await res.json().catch(() => ({}))) as { error?: string };
  if (!res.ok) throw new Error(data.error || "Something went wrong. Please try again.");
  return data as T;
}

export async function logout(to: string) {
  await fetch("/api/auth/logout", { method: "POST", credentials: "same-origin" }).catch(() => undefined);
  window.location.href = to;
}
