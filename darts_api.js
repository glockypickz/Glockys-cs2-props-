// Admin-only Darts tab: the list of Dartslytics widgets the owner pasted in (KV binding BETA, key cfg:darts).
// The widgets load from dartslytics.com in the admin's browser. Nothing is fetched or copied from that site here.
import { isAdmin } from "./beta_auth.js";
export const DARTS_KEY = "cfg:darts";
const MAX = 30, MAX_CODE = 6000;
const json = (o, status = 200) => new Response(JSON.stringify(o), { status, headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" } });

export function widgetUrl(u) {
  try {
    const x = new URL(String(u || ""));
    return x.protocol === "https:" && !x.username && !x.port && /^(?:[a-z0-9-]+\.)*dartslytics\.com$/.test(x.hostname) ? x.href : "";
  } catch (e) { return ""; }
}
// One saved widget: {id, title, h, src} for an iframe or link, {id, title, h, code} for a script embed (shown in a sandbox).
export function cleanWidget(w) {
  if (!w || typeof w !== "object") return null;
  const out = { id: String(w.id || "").replace(/[^a-z0-9]/gi, "").slice(0, 24), title: String(w.title || "").trim().slice(0, 60),
    h: Math.min(2000, Math.max(160, Math.round(Number(w.h)) || 480)) };
  if (!out.id) return null;
  if (w.src) { out.src = widgetUrl(w.src); return out.src ? out : null; }
  const code = String(w.code || "");
  if (!code || code.length > MAX_CODE || !/dartslytics\.com/i.test(code)) return null;
  out.code = code;
  return out;
}
export async function handleDarts(request, env, keyHash) {
  if (!(await isAdmin(request, env, keyHash))) return json({ error: "admin only" }, 403);
  if (!env || !env.BETA) return json({ error: "storage is not set up" }, 503);
  if (request.method === "GET") return json({ widgets: (await env.BETA.get(DARTS_KEY, "json")) || [] });
  if (request.method !== "PUT") return json({ error: "method not allowed" }, 405);
  if (!/^application\/json/i.test(request.headers.get("content-type") || "")) return json({ error: "send JSON" }, 415);
  let b;
  try { b = await request.json(); } catch (e) { return json({ error: "bad JSON" }, 400); }
  if (!b || !Array.isArray(b.widgets) || b.widgets.length > MAX) return json({ error: "send up to " + MAX + " widgets" }, 400);
  const list = b.widgets.map(cleanWidget);
  if (list.includes(null)) return json({ error: "each widget must come from dartslytics.com" }, 400);
  await env.BETA.put(DARTS_KEY, JSON.stringify(list));
  return json({ widgets: list });
}
