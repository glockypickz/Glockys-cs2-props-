// Results for the admin NBA and Hockey tabs. Every letter grade is written down shortly before the game starts and checked against the box score later.
// Kept in private KV under nbr: and hkr:. Nothing here reads or writes any CS2 file, pick, result or track record.
// <K>state = {games: {id: {s: start, a, h, day, n: picks, d: 1 settled | -1 no box score}}, days: {day: {book: tally}}}
// <K>g:<day>:<id> = {id, start, away, home, at, rows: [[book, player id, player, team, stat, line, pick, chance, letter, projection, result]]}   result: number, or "dnp"
import * as NHL from "./hockey_api.js";
import * as NBA from "./nba_api.js";
import HK from "./hockey.js";
import NB from "./nba.js";
const MIN = 6e4, CF = { nba: { P: "/sports/basketball_nba", L: "nbl:", K: "nbr:", api: () => NBA }, nhl: { P: "/sports/hockey_nhl", L: "hkl:", K: "hkr:", api: () => NHL } };
const dayOf = (s) => new Date(Date.parse(s) - 6 * 36e5).toISOString().slice(0, 10), r2 = (x) => Math.round(x * 100) / 100;
const unpack = (r) => ({ book: r[0], id: r[1], player: r[2], team: r[3], stat: r[4], line: r[5], kind: r[6], over: r[7], under: r[8] });
const load = async (KV, K) => (await KV.get(K + "state", "json")) || { games: {}, days: {} };
// Pure: every letter the tab would show for these lines right now.
export function letters(sport, g, x, rows) {
  const out = []; (sport === "nba" ? NB : HK).gradeAll(g, x, rows).forEach((z, i) => { const r = rows[i]; if (z && z.grade && z.pick) out.push([r.book, r.id, r.player, r.team, r.stat, r.line, z.pick === "OVER" ? "O" : "U", r2(z.p), z.grade, r2(z.m)]); });
  return out;
}
export async function gradeGames(sport, env, get, now = Date.now()) {
  const KV = env.WINS, c = CF[sport]; if (!KV || !env.PROPLINE_API_KEY) return 0;
  const lines = await KV.get(c.L + "state", "json"), near = ((lines && lines.games) || []).filter((g) => { const m = (Date.parse(g.start) - now) / MIN; return m > 0 && m <= 30 && (lines.saved || {})[g.id]; });
  if (!near.length) return 0;
  const st = await load(KV, c.K), todo = near.filter((g) => !st.games[g.id]).sort((a, b) => (a.start < b.start ? -1 : 1)).slice(0, 4); let n = 0;
  for (const g of todo) {
    const day = dayOf(g.start), f = await KV.get(c.L + "g:" + day + ":" + g.id, "json"); if (!f) continue;
    try {
      const x = await c.api().gameContext(get, env, { id: g.id, commence_time: f.start || g.start, home_team: g.home, away_team: g.away }, now), rows = letters(sport, { id: g.id, home: g.home, away: g.away, start: g.start }, x, f.rows.map(unpack));
      if (!rows.length) continue; // box scores not ready: try again next run, never after the start
      await KV.put(c.K + "g:" + day + ":" + g.id, JSON.stringify({ id: g.id, start: f.start || g.start, away: g.away, home: g.home, at: now, rows }));
      st.games[g.id] = { s: f.start || g.start, a: g.away, h: g.home, day, n: rows.length }; n++;
    } catch (e) { console.log("grade", sport, g.id, e.message); }
  }
  if (n) await KV.put(c.K + "state", JSON.stringify(st));
  return n;
}
export function tally(rows) {
  const T = {}, add = (o, k, w) => { const a = (o[k] ||= [0, 0]); a[w ? 0 : 1]++; };
  for (const [book, , , , stat, line, pick, p, letter, , act] of rows) {
    if (typeof act !== "number" || act === line) continue; // did not play, or a push
    const t = (T[book] ||= { all: [0, 0], e: 0, g: {}, s: {}, o: {} }), w = act > line === (pick === "O");
    add(t, "all", w); add(t.g, letter, w); add(t.s, stat, w); add(t.o, pick, w); t.e = r2(t.e + p);
  }
  return T;
}
export async function settleGames(sport, env, now = Date.now()) {
  const KV = env.WINS, c = CF[sport]; if (!KV) return 0;
  const st = await load(KV, c.K), open = Object.entries(st.games).filter(([, g]) => !g.d && now - Date.parse(g.s) > 150 * MIN).sort((a, b) => (a[1].s < b[1].s ? -1 : 1)); let n = 0;
  if (!open.length) return 0;
  const box = await c.api().resultReader(KV);
  for (const [id, g] of open) {
    if (n >= 4) break;
    const act = await box(id, g); // null until the collector has read this game; else (player, stat) => number or null
    if (!act) { if (now - Date.parse(g.s) > 6 * 1440 * MIN) { g.d = -1; n++; } continue; }
    const key = c.K + "g:" + g.day + ":" + id, f = await KV.get(key, "json"); if (!f) { g.d = -1; n++; continue; }
    f.rows.forEach((r) => { const v = act(r[1], r[4]); r[10] = v === null ? "dnp" : v; });
    await KV.put(key, JSON.stringify(f));
    const D = (st.days[g.day] ||= {}), T = tally(f.rows);
    for (const b in T) { const t = (D[b] ||= { all: [0, 0], e: 0, g: {}, s: {}, o: {} }), up = (x, y) => { x[0] += y[0]; x[1] += y[1]; }; up(t.all, T[b].all); t.e = r2(t.e + T[b].e); for (const k of ["g", "s", "o"]) for (const j in T[b][k]) up((t[k][j] ||= [0, 0]), T[b][k][j]); }
    g.d = 1; n++;
  }
  if (n) { for (const id in st.games) if (st.games[id].d && now - Date.parse(st.games[id].s) > 30 * 1440 * MIN) delete st.games[id]; await KV.put(c.K + "state", JSON.stringify(st)); }
  return n;
}
// Best plays today: the strongest locked grades (B or better) from every game, one per player, stat and book. Reads saved grades only, no requests.
const TOP = ["A+", "A", "B+", "B"];
export async function readBest(KV, sport, now = Date.now()) {
  const day = dayOf(new Date(now).toISOString()), out = { day, total: 0, games: [], picks: [] }; if (!KV) return out;
  const c = CF[sport], lines = await KV.get(c.L + "state", "json"), { games } = await readResults(KV, sport, day), all = new Set(games.map((g) => String(g.id)));
  for (const g of (lines && lines.games) || []) if (dayOf(g.start) === day) all.add(String(g.id));
  const st = await load(KV, c.K); for (const id in st.games) if (st.games[id].day === day) all.add(id);
  out.total = all.size;
  games.forEach((g, i) => {
    out.games.push({ id: g.id, start: g.start, away: g.away, home: g.home });
    const best = {};
    for (const r of g.rows) { const k = r[0] + "|" + r[1] + "|" + r[4], b = best[k], t = TOP.indexOf(r[8]); if (t >= 0 && (!b || t < TOP.indexOf(b[8]) || (r[8] === b[8] && r[7] > b[7]))) best[k] = r; }
    for (const k in best) out.picks.push([i, ...best[k]]);
  });
  out.picks.sort((a, b) => TOP.indexOf(a[9]) - TOP.indexOf(b[9]) || b[8] - a[8]);
  return out;
}
export async function readResults(KV, sport, day) {
  if (!KV) return { days: {}, games: [] };
  const K = CF[sport].K;
  if (day) { const pg = await KV.list({ prefix: K + "g:" + day + ":", limit: 40 }); return { day, games: (await Promise.all(pg.keys.map((k) => KV.get(k.name, "json")))).filter(Boolean).sort((a, b) => (a.start < b.start ? -1 : 1)) }; }
  const st = await load(KV, K), wait = Object.values(st.games).filter((g) => !g.d); return { days: st.days, waiting: wait.length, picks: wait.reduce((a, g) => a + g.n, 0) };
}
