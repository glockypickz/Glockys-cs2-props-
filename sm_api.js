// Sport Micro (esports.sportmicro.com) for the Games tab: CS2 scores, maps, rounds and event standings.
// The API key lives only in the Worker secret SPORTMICRO_API_KEY; the browser calls these /sm/* routes, never Sport Micro.
// Sport Micro plans have a daily request cap (the free trial allows 300 a day), so every answer is cached at the edge and
// shared by all visitors: today's schedule SM_DAY_TTL s (default 1800, or SM_LIVE_TTL = 600 while a CS2 match is live; lower both on a bigger plan),
// past days 6 h, an open Match Centre 10 min live / 6 h finished, standings 1 h, leagues 7 days. If Sport Micro refuses
// (e.g. 429, cap reached) the last good copy (kept 2 days) is served instead. Display only: nothing here feeds the grader.
//   GET /sm/day?d=YYYY-MM-DD      CS2 matches for that Central-time day (live first), with map names for live/finished ones
//   GET /sm/match?id=<match id>   one match: maps with round scores, and round-by-round winners where Sport Micro has them
//   GET /sm/standings?season=<id> event standings (e.g. Major Swiss stages)
const SM = "https://esports.sportmicro.com";
const CS_CLASS = 298; // Sport Micro "Counter Strike"

export function isSmPath(p) { return p === "/sm/day" || p === "/sm/match" || p === "/sm/standings"; }

function out(obj, maxAge, status) {
  return new Response(JSON.stringify(obj), { status: status || 200,
    headers: { "content-type": "application/json", "Cache-Control": "public, max-age=" + (maxAge || 30) } });
}

const STALE_TTL = 172800;
async function cached(ctx, key, ttl, make) {
  const cache = globalThis.caches && caches.default;
  const req = new Request("https://sm-cache.internal/" + key), old = new Request("https://sm-cache.internal/stale/" + key);
  if (cache) { const hit = await cache.match(req); if (hit) return hit.json(); }
  let val;
  try { val = await make(); } catch (e) {
    const last = cache && (await cache.match(old));
    if (last) return last.json(); // cap reached or Sport Micro down: serve the last good copy
    throw e;
  }
  if (cache && val != null) {
    const body = JSON.stringify(val), put = (r, t) => cache.put(r, new Response(body, { headers: { "content-type": "application/json", "Cache-Control": "public, max-age=" + t } }));
    const p = Promise.all([put(req, ttl), put(old, STALE_TTL)]);
    if (ctx && ctx.waitUntil) ctx.waitUntil(p); else await p;
  }
  return val;
}

async function api(env, path) {
  const r = await fetch(SM + path, { headers: { accept: "application/json", authorization: "Bearer " + env.SPORTMICRO_API_KEY } });
  if (!r.ok) throw new Error("sportmicro " + r.status);
  return r.json();
}

// Sport Micro statuses seen: "upcoming", "finished", "canceled"; anything else (in progress, interrupted...) counts as live.
const NOT_LIVE = new Set(["upcoming", "notstarted", "finished", "ended", "canceled", "cancelled", "postponed", ""]);
const LIVE = (m) => !NOT_LIVE.has(st(m).toLowerCase());
const DONE = (m) => st(m) === "finished" || st(m) === "ended";

// /matches-by-date returns flat fields (status "finished", home_team_score 2, home_team_period_1_score 13);
// /matches returns objects (status {type}, home_team_score {current, period_1}). Read both.
function st(m) { return String((m.status && typeof m.status === "object" ? m.status.type : m.status) || ""); }
function sc(v) { return v && typeof v === "object" ? (v.display ?? v.current ?? null) : (v ?? null); }
function per(m, side, i) {
  const flat = m[side + "_team_period_" + i + "_score"], o = m[side + "_team_score"];
  return flat != null ? flat : (o && typeof o === "object" ? (o["period_" + i] ?? null) : null);
}

function maps(m, games) {
  // Round scores per map come from the match's period scores; names come from /matches-games.
  const g = (games || []).slice().sort((a, b) => String(a.start_time || "").localeCompare(String(b.start_time || "")));
  const res = [];
  for (let i = 1; i <= 5; i++) {
    const h = per(m, "home", i), a = per(m, "away", i), gi = g[i - 1] || {};
    if (((h == null && a == null) || (h === 0 && a === 0)) && !gi.id) continue; // 0-0 = Sport Micro has no data for that map
    res.push({ n: i, map: gi.map || null, game: gi.id || null, rounds: !!gi.has_rounds, h: h ?? null, a: a ?? null });
  }
  // Many matches carry only 1/0 per map (who won it), not round scores: keep the winner, drop the fake score.
  const played = res.filter((x) => x.h != null && x.a != null && (x.h || x.a));
  if (played.length && played.every((x) => x.h <= 1 && x.a <= 1)) {
    for (const x of res) { x.win = x.h > x.a ? "h" : x.a > x.h ? "a" : null; x.h = x.a = null; }
  } else {
    for (const x of res) { if (x.h === 0 && x.a === 0) x.h = x.a = null; x.win = x.h != null && x.a != null && x.h !== x.a ? (x.h > x.a ? "h" : "a") : null; }
  }
  return res.filter((x) => x.win || x.h != null || x.game);
}

function slim(m) {
  return { id: m.id, start: m.start_time, status: st(m), reason: m.status_reason || (m.status && m.status.reason) || null,
    league: m.league_name, league_id: m.league_id, event: m.tournament_name, season_id: m.season_id,
    home: m.home_team_name, away: m.away_team_name, hs: sc(m.home_team_score), as: sc(m.away_team_score),
    home_img: m.home_team_hash_image || null, away_img: m.away_team_hash_image || null };
}

async function leagueClasses(env, ctx, ids) {
  const res = {};
  await Promise.all(ids.map(async (id) => {
    res[id] = await cached(ctx, "league/" + id, 604800, async () => {
      const l = (await api(env, "/leagues?id=eq." + id))[0] || {};
      return { c: l.class_id ?? null };
    });
  }));
  return res;
}

function utcDay(d, add) { const t = new Date(d + "T12:00:00Z"); t.setUTCDate(t.getUTCDate() + add); return t.toISOString().slice(0, 10); }
function centralDay(iso) { return new Intl.DateTimeFormat("en-CA", { timeZone: "America/Chicago" }).format(new Date(iso)); }

async function day(env, ctx, d) {
  // A Central day spans two UTC dates, so read both and keep the matches that start on day d in Central time.
  // Cache slot: a fresh read at most every SM_DAY_TTL s (SM_LIVE_TTL s while that date has a live match); past dates 6 h.
  const today = new Date().toISOString().slice(0, 10), dayTtl = +env.SM_DAY_TTL || 1800, liveTtl = +env.SM_LIVE_TTL || 600;
  const lists = await Promise.all([utcDay(d, 0), utcDay(d, 1)].map(async (u) => {
    const past = u < utcDay(today, -1);
    const flag = await cached(ctx, "live-flag/" + u, past ? 21600 : liveTtl, async () => ({ live: false }));
    const ttl = past ? 21600 : flag.live ? liveTtl : dayTtl, slot = past ? "p" : Math.floor(Date.now() / 1000 / ttl);
    const got = await cached(ctx, "date/" + u + "/" + slot, ttl, async () =>
      ({ at: new Date().toISOString(), ms: ((await api(env, "/matches-by-date?date=eq." + u))[0] || {}).matches || [] }));
    const list = got.ms || [];
    if (!past && list.some(LIVE) !== flag.live) {
      const p = globalThis.caches && caches.default.put(new Request("https://sm-cache.internal/live-flag/" + u),
        new Response(JSON.stringify({ live: list.some(LIVE) }), { headers: { "content-type": "application/json", "Cache-Control": "public, max-age=" + liveTtl } }));
      if (p && ctx && ctx.waitUntil) ctx.waitUntil(p);
    }
    return got;
  }));
  const seen = new Set(), ms = [], at = lists.map((g) => g.at).filter(Boolean).sort()[0] || null;
  for (const m of lists.flatMap((g) => g.ms || [])) { if (seen.has(m.id) || centralDay(m.start_time) !== d) continue; seen.add(m.id); ms.push(m); }
  const cls = await leagueClasses(env, ctx, [...new Set(ms.map((m) => m.league_id))]);
  const cs = ms.filter((m) => { const c = (cls[m.league_id] || {}).c; return c === CS_CLASS || c == null; }); // some CS events (e.g. the Major) have no class yet
  // Per-map winners/scores come with the day list; map names and rounds only load when a Match Centre is opened.
  const withMaps = cs.map((m) => { const s = slim(m); if (LIVE(m) || DONE(m)) s.maps = maps(m, []); return s; });
  const rank = (m) => (LIVE(m) ? 0 : st(m) === "upcoming" || st(m) === "notstarted" ? 1 : 2);
  withMaps.sort((a, b) => rank(a) - rank(b) || String(a.start).localeCompare(String(b.start)));
  return { at, matches: withMaps };
}

async function match(env, ctx, id) {
  const liveTtl = +env.SM_LIVE_TTL || 600;
  const prev = await cached(ctx, "match-state/" + id, 21600, async () => ({ s: "" }));
  const doneBefore = prev.s === "finished", mTtl = doneBefore ? 21600 : liveTtl, mSlot = doneBefore ? "f" : Math.floor(Date.now() / 1000 / mTtl);
  const m = (await cached(ctx, "match/" + id + "/" + mSlot, mTtl, () => api(env, "/matches?id=eq." + id)))[0];
  if (!m) return null;
  if (DONE(m) && !doneBefore && globalThis.caches) {
    const p = caches.default.put(new Request("https://sm-cache.internal/match-state/" + id),
      new Response(JSON.stringify({ s: "finished" }), { headers: { "content-type": "application/json", "Cache-Control": "public, max-age=21600" } }));
    if (ctx && ctx.waitUntil) ctx.waitUntil(p);
  }
  const live = LIVE(m), ttl = DONE(m) ? 21600 : liveTtl, slot = DONE(m) ? "f" : Math.floor(Date.now() / 1000 / ttl);
  const games = await cached(ctx, "games/" + id + "/" + (live ? slot : DONE(m) ? "f" : "u"), ttl, () => api(env, "/matches-games?match_id=eq." + id));
  const s = slim(m);
  s.maps = maps(m, games);
  await Promise.all(s.maps.map(async (mp) => {
    if (!mp.game || !mp.rounds) return;
    try {
      const r = await cached(ctx, "rounds/" + mp.game + "/" + slot, ttl, () => api(env, "/matches-games-rounds?esports_game_id=eq." + mp.game));
      mp.list = (((r || [])[0] || {}).rounds || []).map((x) => x.winner === 1 ? "h" : x.winner === 2 ? "a" : "");
      if (mp.list.length && mp.h == null) { // round score from the round list when the match only had 1/0
        mp.h = mp.list.filter((x) => x === "h").length; mp.a = mp.list.filter((x) => x === "a").length;
      }
    } catch (e) { /* rounds are optional */ }
  }));
  return s;
}

async function standings(env, ctx, season) {
  const S = await cached(ctx, "standings/" + season + "/" + Math.floor(Date.now() / 3600000), 3600, () => api(env, "/standings?season_id=eq." + season));
  return (S || []).map((s) => ({ name: s.tournament_name || s.name, type: s.type,
    teams: (s.competitors || []).map((c) => ({ team: c.team_name, img: c.team_hash_image || null, w: c.wins, l: c.losses, d: c.draws ?? null, pos: c.position ?? null, pts: c.points ?? null }))
      .sort((a, b) => (b.w - a.w) || (a.l - b.l)) }));
}

export async function handleSm(request, env, url, ctx) {
  if (!env.SPORTMICRO_API_KEY) return out({ error: "not set up" }, 300, 503);
  try {
    if (url.pathname === "/sm/day") {
      const d = url.searchParams.get("d") || "";
      if (!/^\d{4}-\d{2}-\d{2}$/.test(d)) return out({ error: "bad day" }, 60, 400);
      const r = await day(env, ctx, d);
      return out({ d, at: r.at, matches: r.matches }, 60);
    }
    if (url.pathname === "/sm/match") {
      const id = url.searchParams.get("id") || "";
      if (!/^\d{1,9}$/.test(id)) return out({ error: "bad id" }, 60, 400);
      const m = await match(env, ctx, id);
      return m ? out({ at: new Date().toISOString(), match: m }, 60) : out({ error: "not found" }, 60, 404);
    }
    const season = url.searchParams.get("season") || "";
    if (!/^\d{1,9}$/.test(season)) return out({ error: "bad season" }, 60, 400);
    return out({ season: +season, stages: await standings(env, ctx, season) }, 300);
  } catch (e) {
    return out({ error: String(e && e.message || e) }, 60, 502);
  }
}
