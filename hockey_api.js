// Admin-only Hockey tab: /admin/hockey?do=home|props|ctx|box|search|player|vs. Reads PropLine (PROPLINE_API_KEY) and returns small, tidy JSON.
// Pages save nothing; hockey_lines.js saves the lines before each game. `get` is worker.js propLineGet (edge-cached, so repeat views cost no requests).
import { isAdmin } from "./beta_auth.js";
import { savedSummary, savedPage } from "./hockey_lines.js";
import { readResults, readBest } from "./sport_results.js";
import { oddsPath } from "./prop_store.js";
import { pastScores } from "./past_scores.js";
import { teamRanks, readShots, scoresPath } from "./hockey_teams.js";
const json = (o, status = 200) => new Response(JSON.stringify(o), { status, headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" } });
const ID = /^nhl:\d{5,9}$/, EV = /^\d{3,12}$/, ABBR = /^[A-Z]{2,4}$/;
const num = (v) => (v === null || v === undefined || v === "" || isNaN(v) ? null : Number(v));
const q = (o) => "?" + new URLSearchParams(o).toString(), P = "/sports/hockey_nhl";
export const MARKETS = { player_shots_on_goal: "sog", goalie_saves: "sv", player_points: "pts", player_goals: "g", player_assists: "a", player_blocked_shots: "blk", player_power_play_points: "ppp" };
export const STAT = { sog: "shots_on_goal", g: "goals", a: "assists", pts: "points_nhl", blk: "blocked_shots", hit: "hits", ppp: "power_play_points", toi: "time_on_ice", sv: "saves", sa: "shots_against", ga: "goals_against" };

// One finished game from the player's side. null for preseason, unfinished games, and games he did not play in.
export function gameRow(g) {
  if (!g || g.status !== "final" || !["regular", "postseason"].includes(g.season_type)) return null;
  const s = g.stats || {}, o = {};
  for (const k in STAT) o[k] = num(s[STAT[k]]);
  if (!o.toi) return null;
  const me = g.is_home === true ? g.home_score : g.is_home === false ? g.away_score : null, op = g.is_home === true ? g.away_score : g.is_home === false ? g.home_score : null;
  return { date: g.commence_time || "", season: g.season || "", post: g.season_type === "postseason", home: g.is_home ?? null, team: g.team_abbr || "", opp: g.opponent || "", oa: g.opponent_abbr || "", me: num(me), op: num(op),
    won: num(me) === null || num(op) === null || me === op ? null : me > op, goalie: o.sv !== null || o.sa !== null, start: s.goalie_started == null ? null : num(s.goalie_started) === 1, ...o };
}
// Every Over line on a game, one row per app, player, stat and line. kind: standard | goblin | demon | promo; mult only on Underdog.
export function propRows(d) {
  const out = new Map();
  for (const b of (d && d.bookmakers) || []) for (const m of b.markets || []) {
    const stat = MARKETS[m.key]; if (!stat || m.period || m.suspended_at) continue;
    for (const o of m.outcomes || []) {
      const line = num(o.point), side = String(o.name || "").toLowerCase();
      if (line === null || !o.description || (side !== "over" && side !== "under")) continue;
      const mult = b.key === "underdog" ? num(o.payout_multiplier) : null, k = [b.key, o.player_id || o.description, stat, line, o.dfs_odds_type || ""].join("|");
      const r = out.get(k) || { book: b.key, player: o.description, id: ID.test(o.player_id || "") ? o.player_id : "", team: o.player_team || "", stat, line, kind: o.dfs_odds_type || "standard", over: null, under: null };
      r[side] = mult ?? 1; out.set(k, r);
    }
  }
  return [...out.values()];
}
// One finished game, skaters only: {id, date, teams: {ANA: {"nhl:1": [name, minutes, shots, power play points, faceoffs taken]}}}
export function boxRow(d) {
  if (!d || d.status !== "final") return null;
  const by = {}, F = { time_on_ice: 1, shots_on_goal: 2, power_play_points: 3, faceoffs_taken: 4, goals: 5, assists: 6, blocked_shots: 7 }, goalie = new Set(), teams = {}, gk = {}, G = {};
  for (const x of d.stats || []) {
    if (!ID.test(x.player_id || "") || !ABBR.test(x.team_abbr || "")) continue;
    if (x.stat_type === "saves") goalie.add(x.player_id);
    if (x.stat_type === "saves" || x.stat_type === "shots_against") (G[x.player_id] ||= { t: x.team_abbr, saves: 0, shots_against: 0 })[x.stat_type] = num(x.stat_value) || 0;
    const f = F[x.stat_type]; if (!f) continue;
    const r = (by[x.player_id] ||= { t: x.team_abbr, v: [x.player_name || "", 0, 0, 0, 0, 0, 0, 0] }); r.v[f] = num(x.stat_value) || 0;
  }
  for (const id in by) if (!goalie.has(id) && by[id].v[1] > 0) (teams[by[id].t] ||= {})[id] = by[id].v;
  for (const id of goalie) if (G[id].shots_against > 0) (gk[G[id].t] ||= {})[id] = [G[id].saves, G[id].shots_against];
  return { id: String(d.id), date: d.commence_time, teams, gk };
}
// Who is hurt, who is dressed, and each team's last 15 finished games before this one.
export function context(ev, scores, inj, lu) {
  const line = ((lu && lu.games) || []).find((g) => String(g.event_id) === String(ev.id)), day = String(ev.commence_time).slice(0, 10);
  return [ev.away_team, ev.home_team].map((name) => {
    const past = (scores || []).filter((g) => g.status === "final" && (g.home_team === name || g.away_team === name) && g.commence_time < ev.commence_time).sort((a, b) => (a.commence_time < b.commence_time ? -1 : 1));
    const L = line && (line.teams || []).find((t) => t.team === name), act = L && L.status === "confirmed" ? L.players.filter((p) => ID.test(p.player_id || "") && p.role !== "inactive").map((p) => p.player_id) : [];
    const gs = ((L && L.players) || []).find((p) => p.position === "G" && p.role === "starter" && ID.test(p.player_id || ""));
    return { name, goalie: gs ? { id: gs.player_id, name: gs.player_name || "", ok: (gs.status || L.status) === "confirmed" } : null, games: past.slice(-15).map((g) => String(g.id)), dressed: act.length >= 15 ? act : null, pos: Object.fromEntries(((L && L.players) || []).filter((p) => p.player_id && p.position).map((p) => [p.player_id, p.position])),
      inj: ((inj && inj.players) || []).filter((p) => p.team === name).map((p) => ({ id: ID.test(p.player_id || "") ? p.player_id : "", name: p.player_name, pos: p.position || "", status: p.status || "", type: p.injury_type || "", back: p.expected_return || "", at: p.source_updated_at || "",
        out: !["day_to_day", "questionable", "probable", "game_time_decision"].includes(p.status_code) && !/day-to-day|questionable|probable/i.test(p.status || ""), soon: !!p.expected_return && p.expected_return <= day })) };
  });
}
const cap = (s) => s.replace(/(^|[\s'-])([a-z])/g, (_, a, b) => a + b.toUpperCase());
export function fullName(p) { // the league feed shortens some names ("C. McDavid"): use the longest spelling it knows
  const n = String(p.name || "");
  if (!/^\S\.\s/.test(n)) return n;
  const last = n.split(/\s+/).slice(1).join(" "), k = (p.known_names || []).filter((x) => !/^\S\.?\s/.test(x) && x.toLowerCase().endsWith(last.toLowerCase())).sort((a, b) => b.length - a.length)[0];
  return k ? cap(k.slice(0, k.length - last.length)) + last : n;
}
export function age(dob, now) {
  const t = Date.parse(dob || ""); if (!t) return null;
  const a = new Date(t), b = new Date(now); return b.getUTCFullYear() - a.getUTCFullYear() - (b.getUTCMonth() < a.getUTCMonth() || (b.getUTCMonth() === a.getUTCMonth() && b.getUTCDate() < a.getUTCDate()) ? 1 : 0);
}
async function teamsFor(get, env, ev, now) {
  const [sc, inj, lu, shots] = await Promise.all([get(scoresPath(now), 3600), get(P + "/injuries", 600), get(P + "/lineups", 180).catch(() => null), readShots(env.WINS)]), rk = teamRanks(sc, shots);
  return context(ev, sc, inj, lu).map((t) => ({ ...t, rk: rk[t.name] || null }));
}
// The results saver's copy of what the page loads: teams plus their saved box scores. Reads storage only for boxes, so it never spends requests on them.
export async function gameContext(get, env, ev, now) {
  const teams = await teamsFor(get, env, ev, now), got = {}, ids = [...new Set(teams.flatMap((t) => t.games))];
  await Promise.all(ids.map(async (i) => { got[i] = await env.WINS.get("hkb:" + i, "json"); }));
  return { id: String(ev.id), teams, got };
}
// Results: what a player did in a finished game, from the saved box scores. null = not read yet
export async function resultReader(KV) {
  return async (id) => {
    const b = await KV.get("hkb:" + id, "json"); if (!b) return null;
    const sk = Object.assign({}, ...Object.values(b.teams)), gk = Object.assign({}, ...Object.values(b.gk));
    return (pid, stat) => { if (stat === "sv") return gk[pid] ? gk[pid][0] : null; const v = sk[pid]; return !v ? null : { sog: v[2], ppp: v[3], g: v[5], a: v[6], pts: v[5] + v[6], blk: v[7] }[stat] ?? null; };
  };
}
export async function handleHockey(request, env, keyHash, get, now = Date.now(), people = async () => ({})) {
  if (!(await isAdmin(request, env, keyHash))) return json({ error: "admin only" }, 403);
  if (request.method !== "GET") return json({ error: "method not allowed" }, 405);
  if (!env.PROPLINE_API_KEY) return json({ error: "The PropLine key is not set up. Add PROPLINE_API_KEY as a Secret in Cloudflare (Runtime variables and secrets)." }, 503);
  const u = new URL(request.url).searchParams, what = u.get("do"), id = u.get("id") || "";
  try {
    const all = await people().catch(() => ({})), info = (i) => { const k = String(i).slice(4); return Object.hasOwn(all || {}, k) ? all[k] : null; };
    const pic = (i) => { const x = info(i); return x && x[0] ? [x[0], x[2], x[3], x[4]] : null; };
    if (what === "home") {
      const ev = await get(P + "/events", 600), games = (Array.isArray(ev) ? ev : []).filter((e) => !e.is_outright && EV.test(String(e.id)) && Date.parse(e.commence_time) > now - 4 * 36e5)
        .sort((a, b) => Date.parse(a.commence_time) - Date.parse(b.commence_time)).slice(0, 24)
        .map((e) => ({ id: String(e.id), start: e.commence_time, live: !!e.live || Date.parse(e.commence_time) <= now, home: e.home_team, away: e.away_team, hl: e.home_team_logo_url || "", al: e.away_team_logo_url || "" }));
      return json({ games: games.filter((g) => !g.live).concat(games.filter((g) => g.live)) }); // started games go last
    }
    if (what === "saved") return json(await savedSummary(env.WINS));
    if (what === "results") return /^(\d{4}-\d\d-\d\d)?$/.test(u.get("day") || "") ? json(await readResults(env.WINS, "nhl", u.get("day"))) : json({ error: "unknown day" }, 400);
    if (what === "best") { const b = await readBest(env.WINS, "nhl", now); b.pics = {}; b.picks.forEach((r) => { b.pics[r[2]] ??= pic(r[2]); }); return json(b); }
    if (what === "export") return env.WINS ? json(await savedPage(env.WINS, u.get("cursor"))) : json({ error: "storage is not set up" }, 503);
    if (what === "props") {
      if (!EV.test(id)) return json({ error: "unknown game" }, 400);
      const at = {}, rows = propRows(await get(oddsPath(P, id, MARKETS), 300, at, u.get("fresh") === "1"));
      const pics = {}; rows.forEach((r) => { if (r.id && !(r.id in pics)) pics[r.id] = pic(r.id); });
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
      return json({ id, teams: await teamsFor(get, env, ev, now) });
    }
    if (what === "box") { // a finished game never changes, so it is kept for a month
      if (!EV.test(id)) return json({ error: "unknown game" }, 400);
      const kept = env.WINS && (await env.WINS.get("hkb:" + id, "json").catch(() => null)), b = kept || boxRow(await get(P + "/events/" + id + "/stats", 2592000)); if (!b) return json({ error: "game not finished" }, 404);
      if (!kept && env.WINS) await env.WINS.put("hkb:" + id, JSON.stringify(b), { expirationTtl: 50 * 86400 }).catch(() => {});
      b.pos = {}; for (const t in b.teams) for (const p in b.teams[t]) { const x = info(p); if (x && x[6]) b.pos[p] = x[6]; }
      return json(b);
    }
    if (what === "search") {
      const s = String(u.get("q") || "").trim().slice(0, 40);
      if (s.length < 2) return json({ players: [] });
      const b = await get(P + "/players" + q({ search: s.toLowerCase(), limit: 12 }), 21600);
      return json({ players: (b.players || []).filter((p) => ID.test(p.player_id)).map((p) => ({ id: p.player_id, name: fullName(p), team: p.team_abbr || "", pic: pic(p.player_id) })) });
    }
    if (what === "player" || what === "vs") {
      if (!ID.test(id)) return json({ error: "unknown player" }, 400);
      const opp = u.get("opp") || "", vs = what === "vs";
      if (vs && !ABBR.test(opp)) return json({ error: "unknown team" }, 400);
      const d = await get(P + "/players/" + id + "/games" + q(vs ? { limit: 20, opponent: opp } : { limit: 100 }), vs ? 21600 : 1800), games = (d.games || []).map(gameRow).filter(Boolean);
      if (vs) return json({ id, opp, games });
      const x = info(id), named = d.player_name && d.player_name !== id ? d.player_name : "", g0 = (d.games || [])[0] || {};
      return json({ id, name: named || String(u.get("n") || "").slice(0, 60) || (x && x[7]) || "Player", team: g0.team_abbr || "", goalie: games.length ? games[0].goalie : false, age: x ? age(x[1], now) : null, ioc: (x && x[5]) || "", pos: (x && x[6]) || "", pic: pic(id), games });
    }
    return json({ error: "not found" }, 404);
  } catch (e) { return json({ error: "PropLine did not answer (" + String(e.message || e).slice(0, 60) + "). Try again in a minute." }, 502); }
}
