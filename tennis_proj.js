// Finds the two players of each posted tennis match at Cito and keeps what the projection needs (tennis_model.js does the maths). Admin Tennis tab only, nothing to do with CS2.
// tnl:in = {<match id>: {at, start, names: [p1, p2], tour, surface, bo, z, a, b} or {at, start, why}}. The same inputs are copied to the match's saved lines (tennis_props.js), so every call can be checked later.
import { photoKey } from "./tennis_api.js";
import { profile, project, call } from "./tennis_model.js";
const MIN = 6e4, DAY = 864e5, LN10 = Math.log(10), AT_ONCE = 5, MIN_GAMES = 5, MIN_RATED = 20;
const EXH = /exhib|six kings|\butr\b|legends/i;
const q = (o) => "?" + new URLSearchParams(o).toString(), n = (v) => (v === null || v === undefined || v === "" || isNaN(v) ? null : Number(v));
const same = (x, y) => { const a = photoKey(x), b = photoKey(y); if (!a || !b) return false; if (a === b) return true; const l = (s) => String(s).normalize("NFKD").replace(/[^\x00-\x7f]/g, "").toLowerCase().match(/[a-z]+/g) || [], u = l(x), v = l(y); return u.length > 1 && v.length > 1 && u.at(-1) === v.at(-1) && u[0][0] === v[0][0]; };
// Cito match -> the numbers the model reads, seen from player id
export function historyRow(m, id) {
  if (!m || m.is_doubles || String(m.outcome || "").toUpperCase() !== "COMPLETED") return null;
  const s = (m.player1 || {}).id === id ? 1 : (m.player2 || {}).id === id ? 2 : 0; if (!s) return null;
  const st = m.stats || {}, won = m.winner_id === id, me = st["player" + s] || st[won ? "winner" : "loser"], op = st["player" + (3 - s)] || st[won ? "loser" : "winner"]; if (!me || !op) return null;
  const r = { tour: m.tour, surface: m.surface, sp: n(me.serve_points), spw: n(me.service_points_won), osp: n(op.serve_points), ospw: n(op.service_points_won), ace: n(me.aces), df: n(me.double_faults), oace: n(op.aces) };
  return r.sp && r.osp && r.spw !== null && r.ospw !== null ? r : null;
}
const rating = (p, surface) => { const e = p.elo || {}, o = n(e.overall); return o && (n(e.matches_rated) || 0) >= MIN_RATED ? [o, n(e[String(surface || "").toLowerCase()]) || o] : null; };
export function due(board, st, now) {
  const by = new Map(); for (const p of (board && board.props) || []) if (p.id && p.p1 && Date.parse(p.start) > now && !by.has(p.id)) by.set(p.id, p);
  return [...by.values()].filter((p) => { const o = st[p.id]; if (!o) return true; const left = Date.parse(p.start) - now, age = now - o.at; return o.why ? age > 360 * MIN : age > 720 * MIN || (left < 240 * MIN && age > 360 * MIN); }).slice(0, AT_ONCE); // a few a run keeps each run light
}
export async function projectTennis(env, get, now = Date.now()) {
  const KV = env.WINS; if (!KV || !env.CITO_API_KEY) return "off";
  const board = await KV.get("tnl:board", "json"); if (!board || !board.props || !board.props.length) return 0;
  const st = (await KV.get("tnl:in", "json")) || {}, todo = due(board, st, now); if (!todo.length) return 0;
  const up = []; for (let page = 1; page <= 5; page++) { const b = await get("/tennis/matches/upcoming" + q({ page_size: 100, page, include: "elo" }), 9000); up.push(...(b.items || [])); if (!b.has_next) break; }
  const from = new Date(now - 88 * DAY).toISOString().slice(0, 10);
  for (const p of todo) {
    const out = { at: now, start: p.start };
    try {
      const m = up.find((x) => !x.is_doubles && Math.abs(Date.parse(x.scheduled_at) - Date.parse(p.start)) < 36 * 36e5 && [[x.player1, x.player2], [x.player2, x.player1]].some(([a, b]) => a && b && same(a.name, p.p1) && same(b.name, p.p2)));
      if (!m) throw new Error("no match");
      const [A, B] = same(m.player1.name, p.p1) ? [m.player1, m.player2] : [m.player2, m.player1], ra = rating(A, m.surface), rb = rating(B, m.surface); if (!ra || !rb) throw new Error("no rating");
      const [ha, hb] = await Promise.all([A, B].map(async (x) => ((await get("/tennis/players/" + x.id + "/matches" + q({ limit: 100, include: "stats", date_from: from }), 10800)).items || []).map((r) => historyRow(r, x.id)).filter(Boolean).slice(0, 40)));
      const a = profile(ha), b = profile(hb); if (Math.min(a.n, b.n) < MIN_GAMES) throw new Error("few matches");
      const r4 = (o) => Object.fromEntries(Object.entries(o).map(([k, v]) => [k, +v.toFixed(4)]));
      Object.assign(out, { names: [p.p1, p.p2], ids: [A.id, B.id], tour: m.tour, surface: m.surface, bo: n(m.best_of) === 5 ? 5 : 3, z: +((.7423 * (ra[0] - rb[0]) + .4038 * (ra[1] - rb[1])) / 400 * LN10).toFixed(4), a: r4(a), b: r4(b), ex: EXH.test([m.tournament_name, p.event].join(" ")) ? 1 : 0 });
    } catch (e) { if (st[p.id] && !st[p.id].why) { st[p.id].at = now; continue; } out.why = String(e.message || e).slice(0, 60); } // keep earlier good numbers
    st[p.id] = out;
  }
  for (const k in st) if (Date.parse(st[k].start) < now - 2 * DAY) delete st[k];
  await KV.put("tnl:in", JSON.stringify(st)); return todo.length;
}
// for the page: adds pick, chance and projection to each posted line
export function withCalls(props, st) {
  const P = {}; return props.map((p) => { const { id, p1, p2, ...o } = p, x = st && st[id]; if (!x || x.why) return { ...o, why: x ? x.why : "" };
    const c = call((P[id] ||= project(x)), p.player === x.names[1] ? "b" : "a", p.market, p.line), i = x.names.indexOf(p.player); return { ...o, pid: i < 0 ? "" : x.ids[i], call: c, ex: x.ex }; });
}
