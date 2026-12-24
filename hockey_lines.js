// Saves PrizePicks + Underdog hockey and NBA lines just before each game, to test the graders on real lines later. Runs on the site's 10-minute
// timer (worker.js scheduled). Private: Cloudflare KV only, never the public repo. Nothing to do with CS2.
// NBA uses the same layout under nbl: instead of hkl:.
// hkl:state = {at, games: [{id, start, home, away}], saved: {id: time}, n, rows, last, err}; hkl:g:<day>:<id> = {id, start, home, away, at, rows: [[book, player id, player, team, stat, line, kind, over, under]]}
import * as NHL from "./hockey_api.js";
import { oddsPath } from "./prop_store.js";
import * as NBA from "./nba_api.js";
const MIN = 6e4, CF = { nhl: { P: "/sports/hockey_nhl", K: "hkl:", api: () => NHL }, nba: { P: "/sports/basketball_nba", K: "nbl:", api: () => NBA } }; // api is read late: the two files import each other
export const pack = (r) => [r.book, r.id, r.player, r.team, r.stat, r.line, r.kind, r.over, r.under];
// Up to 4 games a run (keeps each run light). First any game within 50 minutes with no save yet, then a fresher copy inside 25 minutes.
export function due(st, now) {
  const left = (g) => (Date.parse(g.start) - now) / MIN, s = st.saved || {};
  const open = (st.games || []).filter((g) => left(g) > 0 && left(g) <= 50).sort((a, b) => left(a) - left(b));
  return open.filter((g) => !s[g.id]).concat(open.filter((g) => s[g.id] && left(g) <= 25 && Date.parse(g.start) - s[g.id] > 25 * MIN)).slice(0, 4);
}
export const saveHockeyLines = (env, get, now) => saveLines("nhl", env, get, now);
export const saveNbaLines = (env, get, now) => saveLines("nba", env, get, now);
async function saveLines(sport, env, get, now = Date.now()) {
  const { P, K, api } = CF[sport], STATE = K + "state", G = K + "g:", { propRows, MARKETS } = api();
  const KV = env.WINS; if (!KV || !env.PROPLINE_API_KEY) return "off";
  const st = (await KV.get(STATE, "json")) || { at: 0, games: [], saved: {}, n: 0, rows: 0, last: 0, err: "" }, was = JSON.stringify(st);
  let err = "";
  if (now - st.at > 180 * MIN) {
    try {
      const ev = await get(P + "/events"); if (!Array.isArray(ev)) throw new Error("bad schedule");
      st.games = ev.filter((e) => !e.is_outright && /^\d{3,12}$/.test(String(e.id)) && Date.parse(e.commence_time) > now - 60 * MIN && Date.parse(e.commence_time) < now + 48 * 60 * MIN).map((e) => ({ id: String(e.id), start: e.commence_time, home: e.home_team, away: e.away_team }));
      st.at = now; if (/^schedule/.test(st.err)) st.err = ""; for (const k in st.saved) if (now - st.saved[k] > 72 * 60 * MIN) delete st.saved[k];
    } catch (e) { err = "schedule: " + String(e.message || e).slice(0, 80); st.at = now - 155 * MIN; } // ask again in about 30 minutes, not every run
  }
  for (const g of due(st, now)) {
    try {
      const d = await get(oddsPath(P, g.id, MARKETS));
      if (d.live || Date.parse(d.commence_time) <= now) continue; // never keep an in-game line
      const rows = propRows(d).map(pack); if (!rows.length) { err = "no lines posted for " + g.away + " @ " + g.home; continue; }
      const day = new Date(Date.parse(g.start) - 6 * 36e5).toISOString().slice(0, 10), key = G + day + ":" + g.id, old = st.saved[g.id] ? await KV.get(key, "json") : null;
      await KV.put(key, JSON.stringify({ ...g, start: d.commence_time || g.start, at: now, rows }));
      if (!old) st.n++; st.rows += rows.length - (old ? old.rows.length : 0); st.saved[g.id] = now; st.last = now;
    } catch (e) { err = "lines: " + String(e.message || e).slice(0, 80); }
  }
  if (err || due(st, now).length === 0) st.err = err || (st.last === now ? "" : st.err);
  if (JSON.stringify(st) !== was) await KV.put(STATE, JSON.stringify(st));
  return st;
}
export async function savedSummary(KV, sport = "nhl") {
  const s = KV && (await KV.get(CF[sport].K + "state", "json")); return s ? { on: true, n: s.n, rows: s.rows, last: s.last, at: s.at, err: s.err || "" } : { on: false };
}
// One page of saved games for the download button. 20 reads at a time.
export async function savedPage(KV, cursor, sport = "nhl") {
  const pg = await KV.list({ prefix: CF[sport].K + "g:", limit: 20, cursor: cursor || undefined }), games = (await Promise.all(pg.keys.map((k) => KV.get(k.name, "json")))).filter(Boolean);
  return { games, cursor: pg.list_complete ? "" : pg.cursor };
}
