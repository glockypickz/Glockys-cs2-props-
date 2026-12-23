// NHL team averages and rankings (1 = best of 32) from each team's last 15 games. Goals come from the scores list. Shots need box scores, so the
// 10-minute timer reads a few finished games at a time and keeps only each team's shot total in private KV: hkt:shots = {at, todo: [[id, date]], g: {id: [date, {ABBR: shots}]}, bad: {id: tries}}
import { boxRow } from "./hockey_api.js";
const P = "/sports/hockey_nhl", KEY = "hkt:shots", DAY = 864e5, iso = (t) => new Date(t).toISOString().slice(0, 10);
export const scoresPath = (now) => P + "/scores?" + new URLSearchParams({ date_from: iso(now - 29 * DAY), date_to: iso(now) });
export async function updateShots(env, get, now = Date.now()) {
  const KV = env.WINS; if (!KV || !env.PROPLINE_API_KEY) return "off";
  const s = (await KV.get(KEY, "json")) || { at: 0, todo: [], g: {}, bad: {} };
  if (!s.todo.length && now - s.at < 3 * 36e5) return s;
  if (!s.todo.length) {
    const sc = await get(scoresPath(now)); if (!Array.isArray(sc)) return s;
    s.todo = sc.filter((g) => g.status === "final" && /^\d{3,12}$/.test(String(g.id)) && !(s.g[g.id] && s.g[g.id][2]) && !(s.bad[g.id] >= 3)).sort((a, b) => (a.commence_time < b.commence_time ? 1 : -1)).map((g) => [String(g.id), g.commence_time]);
    s.at = now; for (const o of [s.g]) for (const id in o) if (Date.parse(o[id][0]) < now - 45 * DAY) delete o[id];
  }
  for (const [id, date] of s.todo.splice(0, 4)) {
    try {
      const d = await get(P + "/events/" + id + "/stats"), t = {};
      for (const x of d.stats || []) if (x.stat_type === "shots_on_goal" && x.player_id && /^[A-Z]{2,4}$/.test(x.team_abbr || "")) t[x.team_abbr] = (t[x.team_abbr] || 0) + (Number(x.stat_value) || 0);
      if (d.status !== "final" || Object.keys(t).length !== 2) throw new Error("no box score");
      const b = boxRow(d); if (b) await KV.put("hkb:" + id, JSON.stringify(b), { expirationTtl: 50 * 86400 }); // so opening a game reads no box scores from PropLine
      s.g[id] = [date, t, 1]; delete s.bad[id];
    } catch (e) { s.bad[id] = (s.bad[id] || 0) + 1; }
  }
  await KV.put(KEY, JSON.stringify(s)); return s;
}
export const readShots = async (KV) => (KV && (await KV.get(KEY, "json").catch(() => null))) || { g: {} };
export function teamRanks(scores, shots) {
  const by = {}, g = (shots && shots.g) || {}, avg = (a) => a.reduce((x, y) => x + y, 0) / a.length;
  for (const x of (scores || []).filter((x) => x.status === "final" && x.home_score != null && x.away_score != null).sort((a, b) => (a.commence_time < b.commence_time ? -1 : 1)))
    for (const [n, f, a] of [[x.home_team, x.home_score, x.away_score], [x.away_team, x.away_score, x.home_score]]) (by[n] ||= []).push([Number(f), Number(a), String(x.id)]);
  const T = {};
  for (const n in by) {
    const L = by[n].slice(-15); if (L.length < 8) continue;
    const box = L.map((x) => g[x[2]] && g[x[2]][1]).filter(Boolean), c = {}; for (const b of box) for (const k in b) c[k] = (c[k] || 0) + 1;
    const me = Object.keys(c).filter((k) => c[k] === box.length), r = (T[n] = { n: L.length, gf: avg(L.map((x) => x[0])), ga: avg(L.map((x) => x[1])), sf: null, sa: null });
    if (box.length >= 8 && me.length === 1) { r.sf = avg(box.map((b) => b[me[0]])); r.sa = avg(box.map((b) => b[Object.keys(b).find((k) => k !== me[0])])); }
  }
  const all = Object.values(T), lg = all.length ? avg(all.map((x) => x.ga)) : 0;
  for (const [k, dir] of [["gf", -1], ["ga", 1], ["sf", -1], ["sa", 1]]) if (all.length >= 30 && all.every((x) => x[k] != null)) for (const x of all) x[k + "r"] = 1 + all.filter((y) => dir * (y[k] - x[k]) < -1e-9).length; // ties share the better rank
  for (const x of all) x.gaf = lg ? (x.ga * x.n + 10 * lg) / (x.n + 10) / lg : 1; // goals allowed against the league, pulled toward average
  return T;
}
