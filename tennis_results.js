// Results for the admin Tennis tab: checks each saved Over/Under call against the real match at Cito. Private KV only. Never touches CS2 or the NBA/NHL results.
// Works on the saved lines of tennis_props.js (tnl:d:<day>): a finished match gets done = 1 settled | 2 retired or walkover | -1 never found, and res = [[book, player id, player, "", stat, line, pick, chance, group, projection, result]]
// tnr:state = {days: {day: {book: tally}}}
import { project, call } from "./tennis_model.js";
import { tally } from "./sport_results.js";
const MIN = 6e4, DAY = 864e5, SETTLE_H = 2.5, GIVE_UP = 6, AT_ONCE = 5;
const dayOf = (t) => new Date(t - 6 * 36e5).toISOString().slice(0, 10), q = (o) => "?" + new URLSearchParams(o).toString();
const n = (v) => (v === null || v === undefined || v === "" || isNaN(v) ? null : Number(v));
// The real number for one stat, or null when Cito has no count or the apps could count it differently
export function actual(m, id, stat) {
  const s = (m.player1 || {}).id === id ? 1 : (m.player2 || {}).id === id ? 2 : 0; if (!s) return null;
  const st = m.stats || {}, me = st["player" + s] || st[m.winner_id === id ? "winner" : "loser"] || {}, own = { aces: "aces", double_faults: "double_faults", break_points_won: "break_points_converted" };
  if (own[stat]) return n(me[own[stat]]);
  const sets = (m.sets || []).map((x) => [n(x["player" + s + "_games"]), n(x["player" + (3 - s) + "_games"]), x.is_super_tiebreak]); if (!sets.length || sets.some((x) => x[0] === null || x[1] === null)) return null;
  if (stat === "sets_played") return sets.length;
  if (sets.some((x) => x[2])) return null;
  const sum = (i) => sets.reduce((a, x) => a + x[i], 0);
  return { games_won: sum(0), total_games: sum(0) + sum(1), tiebreakers_played: sets.filter((x) => x[0] + x[1] === 13).length }[stat] ?? null;
}
// The calls as they stood before the match: last saved line, last inputs from before the start
export function callsOf(m) {
  const x = m.in; if (!x || x.why || !(x.at < Date.parse(m.start))) return [];
  const p = project(x); return Object.entries(m.rows).map(([k, v]) => { const [book, player, stat] = k.split("|"), i = x.names.indexOf(player), c = call(p, i === 1 ? "b" : "a", stat, v[1]); if (!c) return null;
    return [book, i < 0 ? "" : x.ids[i], player, "", stat, v[1], c.pick, c.p, x.ex ? "Exhibition" : c.toss ? "Toss-up" : c.p >= .65 ? "Strong" : "Lean", c.m]; }).filter(Boolean);
}
const days = (now, from, to) => { const o = []; for (let i = from; i <= to; i++) o.push(dayOf(now + i * DAY)); return o; };
export async function settleTennis(env, get, now = Date.now()) {
  const KV = env.WINS; if (!KV || !env.CITO_API_KEY) return "off"; let left = AT_ONCE, done = 0, st = null, now_in = null;
  for (const day of days(now, -GIVE_UP - 1, 0)) {
    if (!left) break; const key = "tnl:d:" + day, f = await KV.get(key, "json"); if (!f) continue; let ch = false;
    for (const id in f) {
      const m = f[id], t = Date.parse(m.start), age = now - t; if (!left || m.done || age < SETTLE_H * 60 * MIN || (m.next || 0) > now) continue;
      now_in ||= (await KV.get("tnl:in", "json")) || {}; const late = now_in[id]; if (late && !late.why && late.at < t && !(m.in && m.in.at >= late.at)) m.in = late;
      ch = true; const rows = callsOf(m); if (!rows.length) { m.done = -1; continue; } // nothing was predicted before the start
      left--;
      try {
        const [a, b] = m.in.ids, d = await get("/tennis/players/" + a + "/matches" + q({ limit: 20, include: "stats", date_from: new Date(t - 2 * DAY).toISOString().slice(0, 10) }), 900);
        const r = (d.items || []).find((x) => !x.is_doubles && [(x.player1 || {}).id, (x.player2 || {}).id].sort().join() === [a, b].sort().join() && Math.abs(Date.parse(String(x.match_date).slice(0, 10)) - Date.parse(new Date(t).toISOString().slice(0, 10))) <= DAY), how = String((r || {}).outcome || "").toUpperCase();
        if (/^(RETIRE|WALKOVER|DEFAULT|ABANDON|CANCEL)/.test(how)) { m.done = 2; m.res = rows.map((x) => [...x, "dnp"]); }
        else if (how === "COMPLETED") {
          const act = rows.map((x) => actual(r, x[1] || a, x[4])); if (act.includes(null) && age < 2 * DAY) throw new Error("numbers not in yet");
          m.done = 1; m.res = rows.map((x, i) => [...x, act[i] === null ? "dnp" : act[i]]);
          st ||= (await KV.get("tnr:state", "json")) || { days: {} }; const D = (st.days[day] ||= {}), T = tally(m.res), up = (x, y) => { x[0] += y[0]; x[1] += y[1]; };
          for (const k in T) { const o = (D[k] ||= { all: [0, 0], e: 0, g: {}, s: {}, o: {} }); up(o.all, T[k].all); o.e = Math.round((o.e + T[k].e) * 100) / 100; for (const j of ["g", "s", "o"]) for (const z in T[k][j]) up((o[j][z] ||= [0, 0]), T[k][j][z]); }
          done++;
        } else throw new Error("not finished");
      } catch (e) { if (age > GIVE_UP * DAY) m.done = -1; else m.next = now + 120 * MIN; }
    }
    if (ch) await KV.put(key, JSON.stringify(f));
  }
  if (st) await KV.put("tnr:state", JSON.stringify(st)); return done;
}
export async function readTennisResults(KV, day, now = Date.now()) {
  if (!KV) return { days: {}, games: [], waiting: 0, picks: 0 };
  const games = (f) => Object.entries(f || {}).map(([id, m]) => ({ id, start: m.start, away: m.p1, home: m.p2, done: m.done || 0, rows: m.res || (m.done ? [] : callsOf(m)) })).filter((g) => g.rows.length).sort((a, b) => Date.parse(a.start) - Date.parse(b.start));
  if (day) return { day, games: games(await KV.get("tnl:d:" + day, "json")).filter((g) => g.done || Date.parse(g.start) < now) };
  const st = (await KV.get("tnr:state", "json")) || { days: {} }, open = (await Promise.all(days(now, -GIVE_UP - 1, 2).map((d) => KV.get("tnl:d:" + d, "json")))).flatMap(games).filter((g) => !g.done);
  return { days: st.days, waiting: open.length, picks: open.reduce((a, g) => a + g.rows.length, 0) };
}
