// Tennis lines from PropLine for the admin Tennis tab. One request returns every match; the site's 10-minute timer (worker.js) asks every 3 hours,
// pages only read the saved copy. Regular lines only. Private: Cloudflare KV, never the public repo. Nothing to do with CS2.
// tnl:board = {at, next, err, props: [{id, p1, p2, player, opp, market, line, book, start, event}]}
// tnl:d:<Central day of the match> = {<match id>: {start, p1, p2, event, rows: {"book|player|stat": [first line, latest line, first seen, last seen]}, in: what the projection used}}: kept to test a grader later
const MIN = 6e4, EVERY = 180, BOOKS = ["prizepicks", "underdog"], MAX_AGE = 12 * 60;
export const STATS = { player_aces: "aces", player_double_faults: "double_faults", player_games_won: "games_won", player_break_points_won: "break_points_won", total_games: "total_games", total_sets: "sets_played", total_tiebreaks: "tiebreakers_played" };
export const PATH = "/sports/tennis/odds?" + new URLSearchParams({ bookmakers: BOOKS.join(","), markets: Object.keys(STATS).join(",") });
export function readBoard(d, now) {
  const out = [];
  for (const e of d) {
    if (e.live || e.is_outright || !e.home_team || !e.away_team || !(Date.parse(e.commence_time) > now)) continue;
    const seen = new Set();
    for (const b of e.bookmakers || []) if (BOOKS.includes(b.key)) for (const m of b.markets || []) {
      if (!Object.hasOwn(STATS, m.key) || m.period || m.suspended_at) continue;
      for (const o of m.outcomes || []) {
        if (typeof o.point !== "number" || !o.description || ![undefined, null, "standard"].includes(o.dfs_odds_type)) continue; // no goblins or demons
        const k = [b.key, o.description, STATS[m.key], o.point].join("|"); if (seen.has(k)) continue; seen.add(k); // Over and Under are one line
        out.push({ id: String(e.id), player: o.description, opp: o.description === e.home_team ? e.away_team : o.description === e.away_team ? e.home_team : "", market: STATS[m.key], line: o.point, book: b.key, start: e.commence_time, event: e.tournament || "", p1: e.away_team, p2: e.home_team });
      }
    }
  }
  return out.sort((a, b) => Date.parse(a.start) - Date.parse(b.start));
}
const dayOf = (s) => new Date(Date.parse(s) - 6 * 36e5).toISOString().slice(0, 10);
export async function saveTennisLines(env, get, now = Date.now()) {
  const KV = env.WINS; if (!KV || !env.PROPLINE_API_KEY) return "off";
  const was = (await KV.get("tnl:board", "json")) || { at: 0, next: 0, props: [] }; if (now < was.next - MIN && !was.props.some((p) => !p.id)) return "wait"; // a board without match ids is from before the projections: renew it now
  try {
    const d = await get(PATH); if (!Array.isArray(d)) throw new Error("bad answer");
    const L = readBoard(d, now), days = {}, st = (await KV.get("tnl:in", "json")) || {};
    for (const p of L) (days[dayOf(p.start)] ||= []).push(p);
    for (const day in days) { // one file a day, so a busy slate is still only a couple of writes
      const key = "tnl:d:" + day, f = (await KV.get(key, "json")) || {};
      for (const p of days[day]) { const m = (f[p.id] ||= { p1: p.p1, p2: p.p2, event: p.event, rows: {} }), k = [p.book, p.player, p.market].join("|"), o = m.rows[k]; m.start = p.start; if (st[p.id] && !st[p.id].why) m.in = st[p.id]; m.rows[k] = [o ? o[0] : p.line, p.line, o ? o[2] : now, now]; }
      await KV.put(key, JSON.stringify(f));
    }
    await KV.put("tnl:board", JSON.stringify({ at: now, next: now + EVERY * MIN, err: "", props: L }));
    return L.length;
  } catch (e) { await KV.put("tnl:board", JSON.stringify({ ...was, next: now + 30 * MIN, err: String(e.message || e).slice(0, 80) })); return "error"; }
}
// for the page: the saved board, or null when there is none or it is too old to trust
export async function savedBoard(KV, now) {
  const b = KV && (await KV.get("tnl:board", "json").catch(() => null)); if (!b || !b.at || now - b.at > MAX_AGE * MIN) return null;
  return { at: b.at, props: b.props.filter((p) => Date.parse(p.start) > now).slice(0, 400) };
}
