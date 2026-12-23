// Saved copies of what the NBA and Hockey tabs show, in private KV, so opening the app costs no PropLine requests. The 10-minute timer (worker.js) refreshes them;
// a page only asks PropLine when no copy exists yet or the owner taps Refresh. Nothing to do with CS2. plc:<path> = {at, d}; plc:state = {t: {what: time}}
import * as NHL from "./hockey_api.js";
import * as NBA from "./nba_api.js";
const MIN = 6e4, CF = { nhl: { P: "/sports/hockey_nhl", S: "hkl:state", api: () => NHL }, nba: { P: "/sports/basketball_nba", S: "nbl:state", api: () => NBA } };
export const oddsPath = (P, id, MARKETS) => P + "/events/" + id + "/odds?" + new URLSearchParams({ bookmakers: "prizepicks,underdog", markets: Object.keys(MARKETS).join(",") });
// how long KV keeps each kind of answer, in seconds; 0 = not stored here
export function keep(path) { return /\/odds\?/.test(path) ? 3 * 86400 : /\/players\/ids$/.test(path) ? 2 * 86400 : /\/(events|injuries|lineups)$/.test(path) ? 7 * 86400 : /\/scores\?/.test(path) ? 6 * 3600 : /\/players\/[a-z]+:\d+\/games\?/.test(path) ? 6 * 3600 : 0; }
const keyOf = (path) => { const m = path.match(/^(.*\/events\/\d+\/odds)\?/); return "plc:" + (m ? m[1] : path); };
// only what propRows and the line saver read: about a fifth of the size
export const slim = (d) => ({ live: !!d.live, commence_time: d.commence_time, bookmakers: (d.bookmakers || []).map((b) => ({ key: b.key, markets: (b.markets || []).map((m) => ({ key: m.key, period: m.period || undefined, suspended_at: m.suspended_at || undefined, outcomes: (m.outcomes || []).map((o) => ({ name: o.name, point: o.point, description: o.description, player_id: o.player_id, player_team: o.player_team, dfs_odds_type: o.dfs_odds_type, payout_multiplier: o.payout_multiplier })) })) })) });
async function put(KV, path, d, now) {
  const ttl = keep(path), odds = /\/odds\?/.test(path); if (!KV || !ttl || (odds && (d.live || Date.parse(d.commence_time) <= now))) return; // keep the last lines from before the start
  await KV.put(keyOf(path), JSON.stringify({ at: now, d: odds ? slim(d) : d }), { expirationTtl: ttl }).catch((e) => console.log("prop store", e.message));
}
// for pages: the saved copy when there is one. info.at = when it was saved. fresh = ask PropLine now
export function storedGet(env, live, now = Date.now()) {
  return async (path, ttl, info = {}, fresh = false) => {
    const KV = env.WINS, s = KV && keep(path) ? await KV.get(keyOf(path), "json").catch(() => null) : null;
    if (s && !fresh) { info.at = s.at; return s.d; }
    const d = await live(path, fresh ? 0 : ttl); info.at = now; if (keep(path)) await put(KV, path, d, now);
    return d;
  };
}
// for the timer: always asks PropLine, and leaves the answer behind for the pages
export const savingGet = (env, live, now = Date.now()) => async (path, ttl) => { const d = await live(path, ttl); if (/\/odds\?|\/(events|injuries|lineups)$/.test(path)) await put(env.WINS, path, d, now); return d; };
// What needs a new copy now. games: [{id, start}] of the next two days; t: last refresh times. The line saver covers the last 50 minutes itself.
export function due(sport, games, t, now) {
  const L = games.map((g) => ({ id: g.id, left: (Date.parse(g.start) - now) / MIN })).filter((g) => g.left > 0).sort((a, b) => a.left - b.left), out = [];
  if (!L.length) return out;
  const n = L[0].left, old = (k, m) => now - (t[sport + k] || 0) >= (m - 1) * MIN;
  if (old("inj", n <= 180 ? 30 : n <= 720 ? 120 : 720)) out.push(["inj", "/injuries"]);
  if (old("lu", n <= 120 ? 30 : 480)) out.push(["lu", "/lineups"]);
  for (const g of L) if (g.left > 50 && g.left <= 1800 && old(g.id, g.left > 720 ? 480 : g.left > 180 ? 180 : 60)) out.push([g.id, ""]);
  return out;
}
export async function refreshBoards(env, get, now = Date.now(), room = () => true) {
  const KV = env.WINS; if (!KV || !env.PROPLINE_API_KEY) return 0;
  const st = (await KV.get("plc:state", "json")) || { t: {} }; let n = 0;
  for (const sport of ["nba", "nhl"]) {
    const c = CF[sport], games = ((await KV.get(c.S, "json")) || {}).games || [];
    for (const [k, p] of due(sport, games, st.t, now).slice(0, 6)) {
      if (!room()) break;
      n++; st.t[sport + k] = now; // counted even when it fails, so a dead page is not asked every 10 minutes
      await get(p ? c.P + p : oddsPath(c.P, k, c.api().MARKETS)).catch((e) => console.log("boards", sport, k, e.message));
    }
  }
  if (n) { for (const k in st.t) if (now - st.t[k] > 3 * 1440 * MIN) delete st.t[k]; await KV.put("plc:state", JSON.stringify(st)); }
  return n;
}
