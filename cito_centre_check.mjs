// One-off, read-only: run the Worker's live routes against real Cito / bo3.gg and print what the site would get.
import fs from "node:fs";
const store = new Map();
globalThis.caches = { default: { match: async (k) => { const v = store.get(k.url); return v ? new Response(v.body, { headers: v.headers }) : undefined; },
  put: async (k, r) => { store.set(k.url, { body: await r.text(), headers: Object.fromEntries(r.headers) }); } } };
const W = (await import("./worker.js")).default;
const env = { CITO_API_KEY: process.env.CITO_API_KEY };
const ctx = { waitUntil: (p) => p };
const go = async (p) => { const r = await W.fetch(new Request("https://x" + p), env, ctx); const t = await r.text(); console.log("\n##", p, r.status); return t; };
const A = process.env.TEAM_A || "LAG", B = process.env.TEAM_B || "Voca", BID = process.env.BO3_ID || "135478";
const live = JSON.parse(await go("/cito-live"));
console.log(JSON.stringify(live).slice(0, 2500));
const m = (live.matches || []).find((x) => JSON.stringify(x).includes(A) && JSON.stringify(x).includes(B));
if (m) { const t = await go("/cito-stats/" + encodeURIComponent(m.id) + "?v=check1"); console.log(t.slice(0, 3000)); }
const t2 = await go("/live/" + BID); console.log(t2.slice(0, 3000));
const t3 = await go("/cito-centre?a=" + A + "&b=" + B + "&s=2026-12-11T02:00:00.000%2B00:00"); console.log(t3.slice(0, 1500));
