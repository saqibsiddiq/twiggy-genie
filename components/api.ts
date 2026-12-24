export async function api<T = any>(url: string, method = "GET", body?: unknown): Promise<T> {
  const r = await fetch(url, { method, headers: body ? { "Content-Type": "application/json" } : undefined, body: body ? JSON.stringify(body) : undefined });
  const data = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(data.error?.message ?? "Something went wrong. Try again.");
  return data;
}
export interface Me { name: string; email: string | null; diet: string; allergens: string[]; city: string; address: string; budget: number | null }
export const rupees = (n: number) => `₹${n.toLocaleString("en-IN")}`;
