// Saves PrizePicks + Underdog hockey lines just before each game, to test a hockey grader on real lines later. Runs on the site's 10-minute
// timer (worker.js scheduled). Private: Cloudflare KV only, never the public repo. Nothing to do with CS2.
// hkl:state = {at, games: [{id, start, home, away}], saved: {id: time}, n, rows, last, err}; hkl:g:<day>:<id> = {id, start, home, away, at, rows: [[book, player id, player, team, stat, line, kind, over, under]]}
import { propRows, MARKETS } from "./hockey_api.js";
const P = "/sports/hockey_nhl", MIN = 6e4, STATE = "hkl:state", G = "hkl:g:";
export const pack = (r) => [r.book, r.id, r.player, r.team, r.stat, r.line, r.kind, r.over, r.under];
// Up to 4 games a run (keeps each run light). First any game within 50 minutes with no save yet, then a fresher copy inside 25 minutes.
export function due(st, now) {
  const left = (g) => (Date.parse(g.start) - now) / MIN, s = st.saved || {};
  const open = (st.games || []).filter((g) => left(g) > 0 && left(g) <= 50).sort((a, b) => left(a) - left(b));
  return open.filter((g) => !s[g.id]).concat(open.filter((g) => s[g.id] && left(g) <= 25 && Date.parse(g.start) - s[g.id] > 25 * MIN)).slice(0, 4);
}
export async function saveHockeyLines(env, get, now = Date.now()) {
  const KV = env.WINS; if (!KV || !env.PROPLINE_API_KEY) return "off";
  const st = (await KV.get(STATE, "json")) || { at: 0, games: [], saved: {}, n: 0, rows: 0, last: 0, err: "" }, was = JSON.stringify(st);
  let err = "";
  if (now - st.at > 180 * MIN) {
    try {
      const ev = await get(P + "/events"); if (!Array.isArray(ev)) throw new Error("bad schedule");
      st.games = ev.filter((e) => !e.is_outright && /^\d{3,12}$/.test(String(e.id)) && Date.parse(e.commence_time) > now - 60 * MIN && Date.parse(e.commence_time) < now + 48 * 60 * MIN).map((e) => ({ id: String(e.id), start: e.commence_time, home: e.home_team, away: e.away_team }));
      st.at = now; for (const k in st.saved) if (now - st.saved[k] > 72 * 60 * MIN) delete st.saved[k];
    } catch (e) { err = "schedule: " + String(e.message || e).slice(0, 80); }
  }
  for (const g of due(st, now)) {
    try {
      const d = await get(P + "/events/" + g.id + "/odds?" + new URLSearchParams({ bookmakers: "prizepicks,underdog", markets: Object.keys(MARKETS).join(",") }));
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
export async function savedSummary(KV) {
  const s = KV && (await KV.get(STATE, "json")); return s ? { on: true, n: s.n, rows: s.rows, last: s.last, at: s.at, err: s.err || "" } : { on: false };
}
// One page of saved games for the download button. 20 reads at a time.
export async function savedPage(KV, cursor) {
  const pg = await KV.list({ prefix: G, limit: 20, cursor: cursor || undefined }), games = (await Promise.all(pg.keys.map((k) => KV.get(k.name, "json")))).filter(Boolean);
  return { games, cursor: pg.list_complete ? "" : pg.cursor };
}
