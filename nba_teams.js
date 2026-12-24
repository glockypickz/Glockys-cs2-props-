// What every NBA team does and allows, by position and by court zone, from the last 45 days of box scores. The 10-minute timer reads a few finished games at
// a time and keeps one short row per player in private KV (never in the repo):
//   nbt:i = {at, todo: [[id, date]], done: {id: date}, bad: {id: tries}}      nbt:g:0-5 = {ABBR: {id: [date, opponent, {player: row}]}}      nbt:p:0-5 = part()
const P = "/sports/basketball_nba", DAY = 864e5, KEEP = 45 * DAY, iso = (t) => new Date(t).toISOString().slice(0, 10);
export const COL = ["minutes", "points", "rebounds", "assists", "threes", "threes_attempted", "field_goals_made", "field_goals_attempted", "free_throws_attempted", "steals", "blocks", "turnovers", "personal_fouls",
  "shot_rim_fga", "shot_rim_fgm", "shot_paint_fga", "shot_paint_fgm", "shot_mid_fga", "shot_mid_fgm", "shot_corner3_fga", "shot_corner3_fgm", "shot_atb3_fga", "shot_atb3_fgm"];
export const TEAMS = "ATL BKN BOS CHA CHI CLE DAL DEN DET GSW HOU IND LAC LAL MEM MIA MIL MIN NOP NYK OKC ORL PHI PHX POR SAC SAS TOR UTA WAS".split(" ");
const ID = /^nba:\d{2,12}$/, EXP = 12, shard = (ab) => TEAMS.indexOf(ab) % 6, zero = () => COL.map(() => 0);
export const group = (p) => (/^[GFC]/.test(p || "") ? p[0] : "F"); // PropLine lists Guard, Forward and Center; "G-F" counts as a guard

// one finished game -> {ABBR: {player: row}}, or null when the box score is not complete
export function boxRows(d) {
  if (!d || d.status !== "final") return null;
  const t = {};
  for (const x of d.stats || []) {
    const c = COL.indexOf(x.stat_type); if (c < 0 || !ID.test(x.player_id || "") || !TEAMS.includes(x.team_abbr)) continue;
    ((t[x.team_abbr] ||= {})[x.player_id] ||= zero())[c] = c ? Math.round(Number(x.stat_value) || 0) : Math.round(10 * (Number(x.stat_value) || 0)) / 10;
  }
  for (const a in t) for (const p in t[a]) if (!t[a][p][0]) delete t[a][p];
  const k = Object.keys(t); return k.length === 2 && k.every((a) => Object.keys(t[a]).length >= 7) ? t : null;
}
// One shard's share of the league table. d: what opponents gave up to these players, next to what the players' own rates say (e). o: what these teams did.
export function part(teams, pos) {
  const d = {}, o = {}, n = {};
  for (const ab in teams) {
    const G = Object.values(teams[ab]), tot = {}; n[ab] = G.length;
    for (const g of G) for (const p in g[2]) { const t = (tot[p] ||= zero()); g[2][p].forEach((v, i) => (t[i] += v)); }
    for (const g of G) for (const p in g[2]) {
      const r = g[2][p], q = group(pos[p]), D = ((d[g[1]] ||= {})[q] ||= { a: zero(), e: zero().slice(0, EXP) }), O = ((o[ab] ||= {})[q] ||= zero());
      r.forEach((v, i) => { D.a[i] += v; O[i] += v; if (i < EXP) D.e[i] += (tot[p][i] / tot[p][0]) * r[0]; });
    }
  }
  const f = (a) => a.map((v) => Math.round(v * 10) / 10);
  for (const x in d) for (const q in d[x]) d[x][q] = { a: f(d[x][q].a), e: f(d[x][q].e) };
  for (const x in o) for (const q in o[x]) o[x][q] = f(o[x][q]);
  return { d, o, n };
}
export async function updateGames(env, get, now = Date.now(), room = () => true) {
  const KV = env.WINS; if (!KV || !env.PROPLINE_API_KEY) return "off";
  const s = (await KV.get("nbt:i", "json")) || { at: 0, todo: [], done: {}, bad: {} };
  if (!s.todo.length && now - s.at < 2 * 36e5) return s;
  if (!s.todo.length) {
    const from = Object.keys(s.done).length ? [[0, 5]] : [[0, 22], [23, 45]], sc = [];
    for (const [a, b] of from) { const x = await get(P + "/scores?" + new URLSearchParams({ date_from: iso(now - b * DAY), date_to: iso(now - a * DAY) })); if (Array.isArray(x)) sc.push(...x); }
    const seen = new Set(); s.at = now;
    s.todo = sc.filter((g) => g.status === "final" && /^\d{3,12}$/.test(String(g.id)) && !/pre|star/i.test(g.season_type || "") && !s.done[g.id] && !(s.bad[g.id] >= 3) && !seen.has(g.id) && seen.add(g.id)).sort((a, b) => (a.commence_time < b.commence_time ? 1 : -1)).map((g) => [String(g.id), g.commence_time]);
  }
  const S = {}, load = async (i) => (S[i] ||= (await KV.get("nbt:g:" + i, "json")) || {});
  for (let k = 0; k < 8 && s.todo.length && room(); k++) {
    const [id, date] = s.todo[0];
    try {
      const t = boxRows(await get(P + "/events/" + id + "/stats?stat_type=" + COL.join(","))); if (!t) throw new Error("no box score");
      const [a, b] = Object.keys(t); for (const [x, y] of [[a, b], [b, a]]) ((await load(shard(x)))[x] ||= {})[id] = [date, y, t[x]];
      s.done[id] = date; delete s.bad[id];
    } catch (e) { if (/limit/.test(e.message)) break; s.bad[id] = (s.bad[id] || 0) + 1; }
    s.todo.shift();
  }
  const old = (d) => Date.parse(d) < now - KEEP, touched = Object.keys(S);
  if (touched.length) {
    const all = !s.todo.length || s.todo.length % 3 === 0; // the ranking summaries are rewritten every third run or so: Cloudflare limits storage writes a day
    if (all) for (let i = 0; i < 6; i++) if (!S[i]) { await load(i); touched.push(String(i)); }
    const pos = Object.fromEntries((((await get(P + "/players/ids", 86400).catch(() => null)) || {}).players || []).map((p) => [p.player_id, p.position]));
    for (const i of touched) {
      for (const ab in S[i]) for (const id in S[i][ab]) if (old(S[i][ab][id][0])) delete S[i][ab][id];
      await KV.put("nbt:g:" + i, JSON.stringify(S[i])); if (all) await KV.put("nbt:p:" + i, JSON.stringify(part(S[i], pos)));
    }
  }
  for (const id in s.done) if (old(s.done[id])) delete s.done[id];
  await KV.put("nbt:i", JSON.stringify(s)); return s;
}
const SH = [0, 1, 2, 3, 4, 5], sum = (L) => L.reduce((a, r) => a.map((v, i) => v + r[i])), rd = (v) => Math.round(v * 1000) / 1000;
// League table from the six parts: per game and rank by position (A = everyone), and how hard each defense is for each stat (f, 1 = average).
// Ranks: 1 = most, on both sides. f is pulled toward average and mixes the whole team with the position; strengths were backtested (nba.js).
export function table(parts) {
  const n = {}, d = {}, o = {}, T = {};
  for (const p of parts) if (p) { Object.assign(n, p.n); Object.assign(o, p.o); for (const x in p.d) for (const q in p.d[x]) { const D = ((d[x] ||= {})[q] ||= { a: zero(), e: zero().slice(0, EXP) }); D.a = sum([D.a, p.d[x][q].a]); D.e = sum([D.e, p.d[x][q].e]); } }
  const teams = TEAMS.filter((x) => n[x] >= 5 && d[x] && o[x]), lg = {};
  for (const q of "GFC") { const t = teams.map((x) => o[x][q]).filter(Boolean); lg[q] = t.length ? sum(t) : null; if (lg[q]) lg[q] = lg[q].map((v) => v / (lg[q][0] || 1)); }
  if (!teams.length || !lg.G || !lg.F || !lg.C) return { teams: {}, lg: null, n: 0 };
  for (const x of teams) {
    const all = (m) => sum("GFC".split("").map((q) => m[q] || zero())), D = { A: all(Object.fromEntries("GFC".split("").map((q) => [q, d[x][q] && d[x][q].a]))) }, O = { A: all(o[x]) }, f = {};
    for (const q of "GFC") { D[q] = d[x][q] ? d[x][q].a : zero(); O[q] = o[x][q] || zero(); }
    const R = (qs, i, sh) => { let a = 0, e = 0, b = 0; for (const q of qs) if (d[x][q]) { a += d[x][q].a[i]; e += d[x][q].e[i]; b += lg[q][i] / qs.length; } return (a + sh * b) / (e + sh * b || 1); };
    for (const q of "GFC") f[q] = COL.slice(0, EXP).map((_, i) => (i ? rd(R("GFC".split(""), i, 900) ** 0.35 * R([q], i, 600) ** 0.35) : 1));
    T[x] = { n: n[x], f, def: {}, off: {} }; const ext = (v) => [...v, v[7] - v[5], v[6] - v[4]].map((w) => rd(w / n[x])); // + 2-pointers attempted and made
    for (const q of "AGFC") { T[x].def[q] = ext(D[q]); T[x].off[q] = ext(O[q]); }
  }
  const avg = {}; for (const q of "AGFC") avg[q] = sum(teams.map((x) => T[x].def[q])).map((v) => rd(v / teams.length));
  if (teams.length === 30) for (const s of ["def", "off"]) for (const q of "AGFC") for (const x of teams) (T[x][s + "R"] ||= {})[q] = T[x][s][q].map((_, i) => 1 + teams.filter((y) => T[y][s][q][i] > T[x][s][q][i] + 1e-9).length); // ties share the better rank
  return { teams: T, lg, avg, n: teams.length };
}
export async function teamGames(KV, ab) { return KV && TEAMS.includes(ab) ? ((await KV.get("nbt:g:" + shard(ab), "json")) || {})[ab] || {} : {}; }
// "Show grades now": box scores for just the two teams of one game, 8 a call, kept apart from the collector's own files so the two never overwrite each other.
// nbt:q:<event>:<k> = {id: [date, {ABBR: rows}]}
export async function quickLoad(KV, get, ev, two, past, k) {
  const st = await readGame(KV, two), have = new Set(two.flatMap((a) => st.games[a].map((g) => g[0]))), want = new Map();
  for (const a of two) past.filter((g) => (g.h === a || g.a === a) && g.date < ev.commence_time).sort((x, y) => (x.date < y.date ? 1 : -1)).slice(0, 12).forEach((g) => want.set(g.id, g.date));
  const all = [...want].sort((x, y) => (x[0] < y[0] ? -1 : 1)), mine = all.slice(k * 8, k * 8 + 8), out = {}; let bad = 0; // slices do not depend on what is loaded, so each call is safe to repeat
  const todo = mine.filter(([id]) => !have.has(id)), one = async () => { while (todo.length) { const [id, date] = todo.shift(); try { const t = boxRows(await get(P + "/events/" + id + "/stats?stat_type=" + COL.join(","))); if (t) out[id] = [date, t]; else bad++; } catch (e) { bad++; if (/limit/.test(e.message)) throw e; } } };
  await Promise.all([one(), one(), one()]);
  if (Object.keys(out).length) await KV.put("nbt:q:" + ev.id + ":" + k, JSON.stringify(out), { expirationTtl: 2 * 86400 });
  return { k, more: all.length > k * 8 + 8, of: all.length, bad };
}
export async function addQuick(KV, st, evId, two, pos) {
  if (!KV || !st || (st.table.lg && two.every((a) => st.games[a].length >= 8))) return st;
  const q = Object.assign({}, ...(await Promise.all([0, 1, 2].map((k) => KV.get("nbt:q:" + evId + ":" + k, "json").catch(() => null))))), T = {}; let n = 0;
  for (const id in q) { const [date, t] = q[id], [a, b] = Object.keys(t); for (const [x, y] of [[a, b], [b, a]]) { (T[x] ||= {})[id] = [date, y, t[x]]; if (two.includes(x) && !st.games[x].some((g) => g[0] === id)) { st.games[x].push([id, date, y, t[x]]); n++; } } }
  for (const a of two) st.games[a].sort((x, y) => (x[1] < y[1] ? -1 : 1));
  if (n) st.quick = true;
  if (!st.table.lg) st.table.lg = table([part(T, pos)]).lg; // league pace from these two teams until the full table is ready
  return st;
}
// everything one game needs: both teams' own games plus the league table
export async function readGame(KV, abs) {
  if (!KV) return null;
  const [st, ...x] = await Promise.all([KV.get("nbt:i", "json"), ...[...new Set(abs.map(shard))].map(async (i) => [i, await KV.get("nbt:g:" + i, "json")]), ...SH.map(async (i) => ["p", await KV.get("nbt:p:" + i, "json")])]);
  const g = Object.fromEntries(x.filter((y) => y[0] !== "p")), t = table(x.filter((y) => y[0] === "p").map((y) => y[1]));
  return { done: st ? Object.keys(st.done).length : 0, todo: st ? st.todo.length : 0, table: t, games: Object.fromEntries(abs.map((a) => [a, Object.entries((g[shard(a)] || {})[a] || {}).map(([id, v]) => [id, ...v]).sort((p, q) => (p[1] < q[1] ? -1 : 1))])) };
}
