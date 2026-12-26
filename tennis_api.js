// Admin-only Tennis tab: /admin/tennis?do=home|search|player|h2h. Reads Cito (same key as CS2) and returns small, tidy JSON.
// Credits: player pages ask for the last 88 days only (1 credit; older rows are billed from the 2,500 a month archive allowance).
// Head-to-head costs about 5 archive credits, so it loads only when asked for and is kept for days. `get` is worker.js citoGet (edge-cached).
import { isAdmin } from "./beta_auth.js";
import { savedBoard } from "./tennis_props.js";
import { withCalls } from "./tennis_proj.js";
import { readTennisResults } from "./tennis_results.js";
const json = (o, status = 200) => new Response(JSON.stringify(o), { status, headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" } });
const ID = /^(?:atp|wta)_[a-z0-9]{1,24}$/i;
const DAY = 864e5, num = (v) => (v === null || v === undefined || v === "" || isNaN(v) ? null : Number(v));
const q = (o) => "?" + new URLSearchParams(o).toString();

// Photo for a name from tennis_photos.json (tennis_photos.py): [url, author, licence, file page] or null. Word order does not matter.
export const photoKey = (n) => (String(n || "").normalize("NFKD").replace(/[^\x00-\x7f]/g, "").toLowerCase().match(/[a-z0-9]+/g) || []).sort().join(" ");
export function photoOf(all, name, age, now = Date.now()) {
  const k = photoKey(name), p = Object.hasOwn(all || {}, k) ? all[k] : null;
  if (!p || (num(age) && Math.abs(new Date(now).getUTCFullYear() - p[1] - Number(age)) > 2)) return null; // same name, different person
  return [String(p[0]).split("?")[0], p[2], p[3], p[4]];
}

// One match seen from player `id`: result, score, and that player's own numbers. null for doubles or a match he is not in.
export function matchRow(m, id) {
  if (!m || m.is_doubles) return null;
  const side = m.player1 && m.player1.id === id ? 1 : m.player2 && m.player2.id === id ? 2 : 0;
  if (!side) return null;
  const me = "player" + side, op = "player" + (3 - side), o = m[op] || {}, st = (m.stats || {})[me] || {};
  const sets = (m.sets || []).filter((s) => num(s[me + "_games"]) !== null && num(s[op + "_games"]) !== null);
  // a 10-point deciding tiebreak is stored as a "set" of points: it counts as a set, not as games
  const real = sets.filter((s) => !s.is_super_tiebreak), sum = (k) => real.reduce((a, s) => a + Number(s[k]), 0);
  return { id: m.id, date: String(m.match_date || "").slice(0, 10), event: m.tournament_name || "", surface: m.surface || "", round: m.round || "", bo: num(m.best_of),
    opp: { id: o.id || "", name: o.name || "", rank: num(o.rank) }, won: m.winner_id ? m.winner_id === id : null,
    done: String(m.outcome || m.status || "").toUpperCase() === "COMPLETED" && sets.length > 0,
    score: sets.map((s) => s[me + "_games"] + "-" + s[op + "_games"]).join(" "),
    sets: sets.length || null, gw: real.length ? sum(me + "_games") : null, tg: real.length ? sum(me + "_games") + sum(op + "_games") : null,
    aces: num(st.aces), df: num(st.double_faults), bp: num(st.break_points_converted), bpo: num(st.break_point_opportunities), si: num(st.first_serves_in), sp: num(st.serve_points),
    sw: num(st.first_serves_won), s2: num(st.second_serves_won), bs: num(st.break_points_saved), bf: num(st.break_points_faced) };
}
export function propRow(p) {
  if (!p) return null;
  const line = num(p.line ?? p.current_line), player = p.player_name || (p.player && (p.player.name || p.player.full_name)) || (typeof p.player === "string" ? p.player : "");
  if (line === null || !player) return null;
  return { player, pid: ID.test(p.player_id || "") ? p.player_id : "", market: String(p.market || p.stat_type || ""), line, book: String(p.provider || p.bookmaker || ""),
    opp: p.opponent_name || (typeof p.opponent === "string" ? p.opponent : (p.opponent && p.opponent.name) || ""), start: p.scheduled_at || p.start_time || p.starts_at || "" };
}
// Props come from the saved PropLine board; Cito is only asked when there is no recent copy.
async function home(get, board) {
  const safe = (p, ttl) => get(p, ttl).catch(() => null);
  const [ud, pp, atp, wta] = await Promise.all([board ? null : safe("/tennis/odds/props" + q({ provider: "underdog", limit: 200 }), 600), board ? null : safe("/tennis/odds/props" + q({ provider: "prizepicks", limit: 200 }), 600),
    safe("/tennis/rankings/top" + q({ tour: "ATP", limit: 20 }), 43200), safe("/tennis/rankings/top" + q({ tour: "WTA", limit: 20 }), 43200)]);
  const raw = [ud, pp].flatMap((b) => (b && b.data && b.data.props) || []), props = raw.map(propRow).filter(Boolean);
  const rk = (b) => ((b && b.items) || []).map((x) => ({ rank: x.rank, id: x.player_id, name: x.player_name, ioc: x.ioc }));
  return { props: board ? board.props : props, propsAt: board ? board.at : 0, unread: raw.length - props.length, propsOk: !!(board || (ud && pp)), atp: rk(atp), wta: rk(wta), rankDate: (atp && atp.ranking_date) || "" };
}
async function player(get, id, now) {
  const P = "/tennis/players/" + id, from = new Date(now - 88 * DAY).toISOString().slice(0, 10);
  const [s, m, prof] = await Promise.all([get(P + "/stats", 21600), get(P + "/matches" + q({ limit: 100, include: "stats", date_from: from }), 3600), get(P, 21600).catch(() => null)]);
  let items = m.items || [], old = false;
  if (!items.length) { old = true; items = (await get(P + "/matches" + q({ limit: 10, include: "stats" }), 604800)).items || []; }
  const d = (prof && (prof.player || prof.data || prof)) || {}, sp = s.surface_splits || {}, cut = (x) => x && x.matches_played ? { n: x.matches_played, w: x.matches_won, pct: x.win_percentage } : null;
  return { id, name: s.player_name || d.full_name || "", ioc: d.ioc || "", rank: num(d.current_rank ?? d.rank ?? (d.ranking && d.ranking.current)), age: num(d.age), hand: d.hand || "",
    prize: num((s.career_summary || {}).prize_money_usd), from, old, surfaces: { Hard: cut(sp.hard), Clay: cut(sp.clay), Grass: cut(sp.grass) }, career: cut(sp.overall), matches: items.map((x) => matchRow(x, id)).filter(Boolean) };
}
async function h2h(get, a, b) {
  const d = await get("/tennis/h2h" + q({ player1: a, player2: b }), 259200), S = d.summary || {}, B = d.surface_breakdown || {};
  return { a: { id: a, name: (d.player1 || {}).name, w: S.player1_wins || 0 }, b: { id: b, name: (d.player2 || {}).name, w: S.player2_wins || 0 }, n: S.total_matches || 0,
    surfaces: ["hard", "clay", "grass"].filter((k) => B[k] && B[k].total).map((k) => ({ s: k, a: B[k].player1_wins, b: B[k].player2_wins })),
    matches: (d.matches || []).slice(0, 10).map((m) => ({ date: String(m.date || "").slice(0, 10), event: m.tournament_name || "", surface: m.surface || "", winner: m.winner_name || "", score: (m.score_orientation && m.score_orientation.score_winner) || m.score || "" })) };
}
export async function handleTennis(request, env, keyHash, get, now = Date.now(), photos = async () => ({}), picks = async () => null) {
  if (!(await isAdmin(request, env, keyHash))) return json({ error: "admin only" }, 403);
  if (request.method !== "GET") return json({ error: "method not allowed" }, 405);
  if (!env.CITO_API_KEY) return json({ error: "the Cito key is not set up" }, 503);
  const u = new URL(request.url).searchParams, what = u.get("do");
  try {
    const all = await photos().catch(() => ({})), pic = (o, age) => { if (o && o.name) o.pic = photoOf(all, o.name, age, now); return o; };
    if (what === "home") { const board = await savedBoard(env.WINS, now); if (board) board.props = withCalls(board.props, await env.WINS.get("tnl:in", "json").catch(() => null)); const h = await home(get, board); h.atp.forEach((x) => pic(x)); h.wta.forEach((x) => pic(x)); h.props.forEach((x) => { x.pic = photoOf(all, x.player); });
      const k = await picks().catch(() => null);
      if (k) { for (const p of [...(k.picks || []), ...(k.recent || [])]) { pic(p.p1); pic(p.p2); } k.picks = (k.picks || []).filter((p) => Date.parse(p.start) > now - 6 * 36e5).slice(0, 60); h.winners = k; }
      return json(h); }
    if (what === "results") return /^(\d{4}-\d\d-\d\d)?$/.test(u.get("day") || "") ? json(await readTennisResults(env.WINS, u.get("day"), now)) : json({ error: "unknown day" }, 400);
    if (what === "search") {
      const s = String(u.get("q") || "").trim().slice(0, 40);
      if (s.length < 2) return json({ players: [] });
      const b = await get("/tennis/players/search" + q({ q: s.toLowerCase() }), 86400);
      return json({ players: (b.items || []).filter((p) => ID.test(p.id)).slice(0, 12).map((p) => pic({ id: p.id, name: p.full_name || p.name || "", tour: p.tour || "", ioc: p.ioc || "", rank: num(p.current_rank ?? p.rank) }, p.age)) });
    }
    if (what === "player") {
      if (!ID.test(u.get("id") || "")) return json({ error: "unknown player" }, 400);
      const p = await player(get, u.get("id"), now); pic(p, p.age); p.matches.forEach((m) => pic(m.opp)); return json(p);
    }
    if (what === "h2h") {
      if (!ID.test(u.get("a") || "") || !ID.test(u.get("b") || "") || u.get("a") === u.get("b")) return json({ error: "pick two different players" }, 400);
      const h = await h2h(get, u.get("a"), u.get("b")); pic(h.a); pic(h.b); return json(h);
    }
    return json({ error: "not found" }, 404);
  } catch (e) { return json({ error: "Cito did not answer (" + String(e.message || e).slice(0, 60) + "). Try again in a minute." }, 502); }
}
