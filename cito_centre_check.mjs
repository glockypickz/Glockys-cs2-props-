// One-off, read-only: run the Worker's /cito-centre route against real Cito for a few of today's matches and print what it returns.
import fs from "node:fs";
const store = new Map();
globalThis.caches = { default: { match: async (k) => { const v = store.get(k.url); return v ? new Response(v.body, { headers: v.headers }) : undefined; },
  put: async (k, r) => { store.set(k.url, { body: await r.text(), headers: Object.fromEntries(r.headers) }); } } };
const W = (await import("./worker.js")).default;
const env = { CITO_API_KEY: process.env.CITO_API_KEY };
const ctx = { waitUntil: (p) => p };
let calls = 0; const of = globalThis.fetch;
globalThis.fetch = (u, o) => { if (String(u).includes("citoapi")) { calls++; console.log("  cito GET", String(u).replace(/^.*\/api\/v1/, "")); } return of(u, o); };
const G = JSON.parse(fs.readFileSync("games.json", "utf8")).games;
const now = Date.now();
const pick = G.filter((g) => Math.abs(Date.parse(g.start) - now) < 30 * 3600e3).sort((x, y) => Math.abs(Date.parse(x.start) - now) - Math.abs(Date.parse(y.start) - now)).slice(0, 6);
for (const g of pick) {
  const u = "https://x/cito-centre?a=" + encodeURIComponent(g.team1) + "&b=" + encodeURIComponent(g.team2) + "&s=" + encodeURIComponent(g.start);
  console.log("\n==", g.team1, "vs", g.team2, g.start, g.status);
  const r = await W.fetch(new Request(u), env, ctx);
  console.log(r.status, (await r.text()).slice(0, 1500));
}
// Show what Cito's lists look like, to check team-name matching.
for (const k of Object.keys(Object.fromEntries(store))) {}
for (const [k, v] of store) if (/live|upcoming|recent/.test(k)) {
  const b = JSON.parse(v.body); const rows = Array.isArray(b) ? b : Array.isArray(b.data) ? b.data : (b.data && b.data.matches) || [];
  console.log("\n--", decodeURIComponent(k), "rows", rows.length, "keys", rows[0] ? Object.keys(rows[0]).join(",") : JSON.stringify(b).slice(0, 300));
  for (const x of rows.slice(0, 8)) console.log("   ", x.team1Name, "|", x.team2Name, "|", x.startsAt, "|", x.status);
}
console.log("\ncito calls", calls);
