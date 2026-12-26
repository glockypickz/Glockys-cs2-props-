// Admin-only NBA tab: /admin/nba?do=home|props|ctx|search|player. Reads PropLine (PROPLINE_API_KEY, the same key as Hockey) and returns small, tidy JSON.
// Pages save nothing; hockey_lines.js saves the lines before each game and nba_teams.js collects box scores in the background. Never touches CS2. `get` is worker.js propLineGet (edge-cached, so repeat views cost no requests).
import { isAdmin } from "./beta_auth.js";
import { age } from "./hockey_api.js";
import { savedSummary, savedPage } from "./hockey_lines.js";
import { readResults, readBest } from "./sport_results.js";
import { oddsPath } from "./prop_store.js";
import { pastScores, pastGames } from "./past_scores.js";
import { readGame, quickLoad, addQuick, teamGames, COL, group, TEAMS } from "./nba_teams.js";
const json = (o, status = 200) => new Response(JSON.stringify(o), { status, headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" } });
const ID = /^nba:\d{2,12}$/, EV = /^\d{3,12}$/, P = "/sports/basketball_nba";
const num = (v) => (v === null || v === undefined || v === "" || isNaN(v) ? null : Number(v));
const q = (o) => "?" + new URLSearchParams(o).toString();
export const MARKETS = { player_points: "pts", player_rebounds: "reb", player_assists: "ast", player_threes: "tpm", player_points_rebounds_assists: "pra", player_points_rebounds: "pr", player_points_assists: "pa", player_rebounds_assists: "ra", player_steals: "stl", player_blocks: "blk", player_blocks_steals: "sb", player_turnovers: "tov",
  player_field_goals_made: "fgm", player_field_goals_attempted: "fga", player_twos_made: "twm", player_twos_attempted: "twa", player_threes_attempted: "tpa" };
const STAT = { min: "minutes", pts: "points", reb: "rebounds", ast: "assists", tpm: "threes", stl: "steals", blk: "blocks", tov: "turnovers", fga: "field_goals_attempted", fgm: "field_goals_made", tpa: "threes_attempted", twa: "twos_attempted", twm: "twos_made", fta: "free_throws_attempted", pf: "personal_fouls",
  rima: "shot_rim_fga", rimm: "shot_rim_fgm", pna: "shot_paint_fga", pnm: "shot_paint_fgm", mida: "shot_mid_fga", midm: "shot_mid_fgm", c3a: "shot_corner3_fga", c3m: "shot_corner3_fgm", ab3a: "shot_atb3_fga", ab3m: "shot_atb3_fgm" };

const ABBR = Object.fromEntries("Atlanta Hawks:ATL|Brooklyn Nets:BKN|Boston Celtics:BOS|Charlotte Hornets:CHA|Chicago Bulls:CHI|Cleveland Cavaliers:CLE|Dallas Mavericks:DAL|Denver Nuggets:DEN|Detroit Pistons:DET|Golden State Warriors:GSW|Houston Rockets:HOU|Indiana Pacers:IND|Los Angeles Clippers:LAC|Los Angeles Lakers:LAL|Memphis Grizzlies:MEM|Miami Heat:MIA|Milwaukee Bucks:MIL|Minnesota Timberwolves:MIN|New Orleans Pelicans:NOP|New York Knicks:NYK|Oklahoma City Thunder:OKC|Orlando Magic:ORL|Philadelphia 76ers:PHI|Phoenix Suns:PHX|Portland Trail Blazers:POR|Sacramento Kings:SAC|San Antonio Spurs:SAS|Toronto Raptors:TOR|Utah Jazz:UTA|Washington Wizards:WAS".split("|").map((x) => x.split(":")));
// One finished game from the player's side. null for preseason, unfinished games, and games he did not play in.
export function gameRow(g) {
  if (!g || g.status !== "final" || !g.season_type || /pre|star/i.test(g.season_type)) return null;
  const s = g.stats || {}, o = {};
  for (const k in STAT) o[k] = num(s[STAT[k]]);
  if (!o.min) return null;
  const add = (...k) => (k.some((x) => o[x] === null) ? null : k.reduce((a, x) => a + o[x], 0));
  o.pra = add("pts", "reb", "ast"); o.pr = add("pts", "reb"); o.pa = add("pts", "ast"); o.ra = add("reb", "ast"); o.sb = add("stl", "blk");
  const h = g.is_home, me = num(h === true ? g.home_score : h === false ? g.away_score : null), op = num(h === true ? g.away_score : h === false ? g.home_score : null);
  return { date: g.commence_time || "", season: g.season || "", post: g.season_type !== "regular", home: h ?? null, team: g.team_abbr || "", opp: g.opponent || "", oa: g.opponent_abbr || "", me, op, won: me === null || op === null || me === op ? null : me > op, ...o };
}
// One row per app, player, stat and line. kind: standard | goblin | demon | promo; over/under are payout multipliers (Underdog only, else 1), null when that side is not offered.
export function propRows(d) {
  const out = new Map();
  for (const b of (d && d.bookmakers) || []) for (const m of b.markets || []) {
    const stat = MARKETS[m.key]; if (!stat || m.period || m.suspended_at) continue;
    for (const o of m.outcomes || []) {
      const line = num(o.point), side = String(o.name || "").toLowerCase();
      if (line === null || !o.description || (side !== "over" && side !== "under")) continue;
      const kind = o.dfs_odds_type || "standard", k = [b.key, o.player_id || o.description, stat, line, kind].join("|");
      const r = out.get(k) || { book: b.key, player: o.description, id: ID.test(o.player_id || "") ? o.player_id : "", team: o.player_team || "", stat, line, kind, over: null, under: null };
      r[side] = (b.key === "underdog" ? num(o.payout_multiplier) : null) ?? 1; out.set(k, r);
    }
  }
  return [...out.values()];
}
// Each team's injuries (the NBA's own report first, when it has one) and starters.
export function context(ev, inj, lu) {
  const line = ((lu && lu.games) || []).find((g) => String(g.event_id) === String(ev.id));
  return [ev.away_team, ev.home_team].map((name) => {
    const L = line && (line.teams || []).find((t) => t.team === name), st = ((L && L.players) || []).filter((p) => p.role === "starter");
    const act = L && L.status === "confirmed" ? L.players.filter((p) => ID.test(p.player_id || "") && p.role !== "inactive").map((p) => p.player_id) : [];
    return { name, dressed: act.length >= 8 ? act : null, ok: !!L && L.status === "confirmed", five: st.length === 5 ? st.map((p) => ({ id: ID.test(p.player_id || "") ? p.player_id : "", name: p.player_name || "", pos: p.position || "" })) : [],
      inj: ((inj && inj.players) || []).filter((p) => p.team === name).map((p) => {
        // the NBA's report counts only when it is about this game; an older one says nothing about tonight
        const now = p.official_status && Math.abs(Date.parse(p.official_game_at) - Date.parse(ev.commence_time)) < 6 * 36e5;
        return { id: ID.test(p.player_id || "") ? p.player_id : "", name: p.player_name || "", pos: p.position || "", status: (now ? p.official_status : p.status) || "", nba: !!now, type: p.injury_type || "", back: p.expected_return || "" };
      }) };
  });
}
// everything one game's grades need; the page and the results saver both use it
export async function gameContext(get, env, ev) {
  const [inj, lu] = await Promise.all([get(P + "/injuries", 600), get(P + "/lineups", 180).catch(() => null)]);
  const names = [ev.away_team, ev.home_team], ids = await get(P + "/players/ids", 86400).catch(() => null), roster = ((ids || {}).players || []);
  const ab = names.map((n) => ABBR[n]).filter((a) => TEAMS.includes(a)), st = ab.length === 2 ? await readGame(env.WINS, ab).then((s) => addQuick(env.WINS, s, String(ev.id), ab, Object.fromEntries(roster.map((p) => [p.player_id, p.position])))).catch(() => null) : null, who = {};
  if (st) for (const a of ab) for (const g of st.games[a]) for (const p in g[3]) who[p] = null;
  for (const p of roster) if (p.player_id in who) who[p.player_id] = [p.name, group(p.position), p.team_abbr || ""];
  const T = st && st.table.teams;
  return { id: String(ev.id), start: ev.commence_time, who, lg: st && st.table.lg, avg: st && st.table.avg, full: !!st && st.table.n === 30, quick: !!st && !!st.quick, done: st ? st.done : 0, todo: st ? st.todo : 0,
    teams: context(ev, inj, lu).map((t) => { const a = ABBR[t.name] || ""; return { ...t, ab: a, games: (st && st.games[a]) || [], tb: (T && T[a]) || null }; }) };
}
// Results: what a player did in a finished game, from the saved box scores. null = not read yet
export async function resultReader(KV) {
  const done = ((await KV.get("nbt:i", "json")) || { done: {} }).done || {}, seen = {};
  return async (id, g) => {
    if (!done[id]) return null;
    const by = {}; for (const n of [g.a, g.h]) { const a = ABBR[n], T = (seen[a] ||= await teamGames(KV, a)), x = T[id]; if (!x) return null; Object.assign(by, x[2]); }
    return (pid, stat) => { if (!by[pid]) return null; const s = Object.fromEntries(COL.map((c, i) => [c, by[pid][i]])); s.twos_attempted = s.field_goals_attempted - s.threes_attempted; s.twos_made = s.field_goals_made - s.threes; const r = gameRow({ status: "final", season_type: "regular", stats: s }); return r && typeof r[stat] === "number" ? r[stat] : null; };
  };
}
export async function handleNba(request, env, keyHash, get, now = Date.now(), people = async () => ({})) {
  if (!(await isAdmin(request, env, keyHash))) return json({ error: "admin only" }, 403);
  if (request.method !== "GET") return json({ error: "method not allowed" }, 405);
  if (!env.PROPLINE_API_KEY) return json({ error: "The PropLine key is not set up. Add PROPLINE_API_KEY as a Secret in Cloudflare (Runtime variables and secrets)." }, 503);
  const u = new URL(request.url).searchParams, what = u.get("do"), id = u.get("id") || "";
  try {
    const all = await people().catch(() => ({})), info = (i) => { const k = String(i).slice(4); return Object.hasOwn(all || {}, k) ? all[k] : null; };
    const pic = (i) => { const x = info(i); return x && x[0] ? [x[0], x[2], x[3], x[4]] : null; };
    if (what === "home") {
      const ev = await get(P + "/events", 600), games = (Array.isArray(ev) ? ev : []).filter((e) => !e.is_outright && EV.test(String(e.id)) && Date.parse(e.commence_time) > now - 4 * 36e5 && Date.parse(e.commence_time) < now + 4 * 864e5)
        .sort((a, b) => Date.parse(a.commence_time) - Date.parse(b.commence_time)).slice(0, 40).map((e) => ({ id: String(e.id), start: e.commence_time, live: !!e.live || Date.parse(e.commence_time) <= now, home: e.home_team, away: e.away_team }));
      return json({ games });
    }
    if (what === "saved") return json(await savedSummary(env.WINS, "nba"));
    if (what === "results") return /^(\d{4}-\d\d-\d\d)?$/.test(u.get("day") || "") ? json(await readResults(env.WINS, "nba", u.get("day"))) : json({ error: "unknown day" }, 400);
    if (what === "best") { const b = await readBest(env.WINS, "nba", now); b.pics = {}; b.picks.forEach((r) => { b.pics[r[2]] ??= pic(r[2]); }); return json(b); }
    if (what === "export") return env.WINS ? json(await savedPage(env.WINS, u.get("cursor"), "nba")) : json({ error: "storage is not set up" }, 503);
    if (what === "props") {
      if (!EV.test(id)) return json({ error: "unknown game" }, 400);
      const at = {}, rows = propRows(await get(oddsPath(P, id, MARKETS), 300, at, u.get("fresh") === "1")), pics = {};
      rows.forEach((r) => { if (r.id && !(r.id in pics)) pics[r.id] = pic(r.id); });
      return json({ id, rows, pics, at: at.at || now });
    }
    if (what === "sim") {
      if (!EV.test(id)) return json({ error: "unknown game" }, 400);
      const ev = (await get(P + "/events", 600)).find((e) => String(e.id) === id); if (!ev) return json({ error: "This game is no longer listed." }, 404);
      return json({ id, away: ev.away_team, home: ev.home_team, games: await pastScores(get, P, now) });
    }
    if (what === "ctx") {
      if (!EV.test(id)) return json({ error: "unknown game" }, 400);
      const ev = (await get(P + "/events", 600)).find((e) => String(e.id) === id); if (!ev) return json({ error: "This game is no longer listed." }, 404);
      return json(await gameContext(get, env, ev, now));
    }
    if (what === "load") { // the owner asked for this game's grades now: about 25 requests
      if (!EV.test(id)) return json({ error: "unknown game" }, 400);
      const ev = (await get(P + "/events", 600)).find((e) => String(e.id) === id), k = Number(u.get("k") || 0); if (!ev) return json({ error: "This game is no longer listed." }, 404);
      const two = [ev.away_team, ev.home_team].map((n) => ABBR[n]).filter((a) => TEAMS.includes(a)); if (two.length !== 2 || ![0, 1, 2].includes(k) || !env.WINS) return json({ error: "No box scores for this game." }, 400);
      const past = (await pastGames(get, P, now)).map((g) => ({ id: String(g.id), date: g.commence_time, h: ABBR[g.home_team], a: ABBR[g.away_team] }));
      return json(await quickLoad(env.WINS, get, ev, two, past, k));
    }
    if (what === "search") {
      const s = String(u.get("q") || "").trim().slice(0, 40); if (s.length < 3) return json({ players: [] });
      const plain = (x) => String(x || "").normalize("NFD").replace(/[^a-zA-Z ]/g, "").toLowerCase(), k = plain(s), b = (await get(P + "/players/ids", 86400)) || {};
      return json({ players: (b.players || []).filter((p) => ID.test(p.player_id) && plain(p.name).includes(k)).slice(0, 12).map((p) => ({ id: p.player_id, name: p.name || "", team: p.team_abbr || "", pic: pic(p.player_id) })) });
    }
    if (what === "player") {
      if (!ID.test(id)) return json({ error: "unknown player" }, 400);
      if (u.get("full") !== "1") { // his games from the saved box scores: no request
        const p = (((await get(P + "/players/ids", 86400).catch(() => null)) || {}).players || []).find((x) => x.player_id === id), T = p ? await teamGames(env.WINS, p.team_abbr) : {}, mine = Object.keys(T).filter((g) => T[g][2][id]);
        if (mine.length) {
          const sc = Object.fromEntries((await pastGames(get, P, now).catch(() => [])).map((g) => [String(g.id), g])), x = info(id), full = Object.fromEntries(Object.entries(ABBR).map(([n, a]) => [a, n]));
          const games = mine.map((g) => { const [date, opp, rows] = T[g], s = Object.fromEntries(COL.map((c, i) => [c, rows[id][i]])), e = sc[g] || {}; s.twos_attempted = s.field_goals_attempted - s.threes_attempted; s.twos_made = s.field_goals_made - s.threes;
            return gameRow({ status: "final", season_type: "regular", season: "now", commence_time: date, is_home: e.home_team ? ABBR[e.home_team] === p.team_abbr : null, home_score: e.home_score, away_score: e.away_score, team_abbr: p.team_abbr, opponent: full[opp] || opp, opponent_abbr: opp, stats: s }); }).filter(Boolean).sort((a, b) => (a.date < b.date ? 1 : -1));
          if (games.length) return json({ id, short: true, name: p.name, team: p.team_abbr, age: x ? age(x[1], now) : null, ioc: (x && x[5]) || "", pos: (x && x[6]) || "", pic: pic(id), games });
        }
      }
      const d = await get(P + "/players/" + id + "/games" + q({ limit: 100 }), 1800), x = info(id), named = d.player_name && d.player_name !== id ? d.player_name : "";
      return json({ id, name: named || String(u.get("n") || "").slice(0, 60) || (x && x[7]) || "Player", team: ((d.games || [])[0] || {}).team_abbr || "", age: x ? age(x[1], now) : null, ioc: (x && x[5]) || "", pos: (x && x[6]) || "", pic: pic(id), games: (d.games || []).map(gameRow).filter(Boolean) });
    }
    return json({ error: "not found" }, 404);
  } catch (e) { return json({ error: "PropLine did not answer (" + String(e.message || e).slice(0, 60) + "). Try again in a minute." }, 502); }
}
