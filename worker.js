// Glockys Prop Grader: serves the site files, but only hands out lines_history.json (locked picks and results) and tune_report.json (daily grader check) to the admin.
// The file stores only a fingerprint (SHA-256 hash) of the admin key, so the key itself is never in the public repo.
import { gate, handleAuth, isAdmin } from "./beta_auth.js";
import { handlePush, handlePushAdmin, isPushAdminPath } from "./push.js";
import { handleSupport, handleSupportAdmin, isSupportAdminPath } from "./support_api.js";
import { handleAsk, isAskPath } from "./ask_ai.js";
import { handleWins, isWinsPath } from "./wins_api.js";
import { handleTennis } from "./tennis_api.js";
import { saveTennisLines } from "./tennis_props.js";
import { projectTennis } from "./tennis_proj.js";
import { settleTennis } from "./tennis_results.js";
import { handleHockey } from "./hockey_api.js";
import { handleNba } from "./nba_api.js";
import { gradeGames, settleGames } from "./sport_results.js";
import { storedGet, savingGet, refreshBoards } from "./prop_store.js";
import { updateGames } from "./nba_teams.js";
import { saveHockeyLines, saveNbaLines } from "./hockey_lines.js";
import { updateShots } from "./hockey_teams.js";
import { handleSlip, isSlipPath } from "./slip_ai.js";

const KEY_HASH = "07ba3c41d62c5e42aee4040361070343a7454bafdc5ed8490c3b5c1ae2271a4d";

async function sha256(text) {
  const buf = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
  return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

// Live prop tracker: /live/<bo3.gg match id> -> Maps 1-2 status and per-player kills / headshots for maps bo3.gg has
// posted (it publishes a map's player stats only after the map ends). Read-only proxy (bo3.gg sends no CORS header),
// cached 60 s at the edge so many viewers cause at most one bo3.gg call per match per minute.
const BO3 = "https://api.bo3.gg/api/v1";
const BO3_H = { accept: "application/json", origin: "https://bo3.gg", referer: "https://bo3.gg/",
  "user-agent": "Mozilla/5.0 (compatible; GlockysPropGrader/1.0)" };

function liveJson(obj, status) {
  return new Response(JSON.stringify(obj), { status: status || 200,
    headers: { "content-type": "application/json", "Cache-Control": "public, max-age=60" } });
}

async function live(url, ctx) {
  const id = (url.pathname.match(/^\/live\/(\d{1,9})$/) || [])[1];
  if (!id) return liveJson({ error: "bad match id" }, 400);
  const cache = caches.default, key = new Request("https://live-cache.internal/" + id);
  const hit = await cache.match(key);
  if (hit) return hit;
  const q = new URLSearchParams({ "filter[matches.id][eq]": id, with: "games" });
  const r = await fetch(BO3 + "/matches?" + q.toString(), { headers: BO3_H });
  if (!r.ok) return liveJson({ id: +id, error: "bo3.gg " + r.status }, 502);
  const m = ((await r.json()).results || [])[0];
  if (!m) return liveJson({ id: +id, found: false, maps: [], players: [] });
  const games = (m.games || []).filter((g) => g.number === 1 || g.number === 2).sort((a, b) => a.number - b.number);
  const maps = [], players = [];
  for (const g of games) {
    maps.push({ n: g.number, map: g.map_name || null, status: g.status || null,
      score: [g.winner_clan_score ?? null, g.loser_clan_score ?? null] });
    if (g.status !== "finished" && g.status !== "current") continue;
    const ps = await fetch(BO3 + "/games/" + g.id + "/players_stats", { headers: BO3_H });
    if (!ps.ok) continue;
    for (const p of (await ps.json()) || []) {
      const sp = p.steam_profile || {};
      const name = sp.nickname || (sp.player || {}).nickname;
      if (name) players.push({ n: g.number, name, team: p.clan_name || null, kills: p.kills ?? null, hs: p.headshots ?? null });
    }
  }
  const out = liveJson({ id: +id, at: new Date().toISOString(), status: m.status || null,
    score: [m.team1_score ?? null, m.team2_score ?? null], maps, players });
  ctx.waitUntil(cache.put(key, out.clone()));
  return out;
}

// Live scores from Cito (/cs2/live costs 0 credits): one call per CITO_LIVE_TTL seconds at most, shared by every viewer through
// the edge cache. The key (CITO_API_KEY, a Worker secret) never reaches the browser. Only the fields the Games tab uses are passed on.
const CITO = "https://api.citoapi.com/api/v1";
let TENNIS_PICS = null; // the parsed list, kept while this Worker instance lives
async function tennisPhotos(env, url) {
  if (TENNIS_PICS) return TENNIS_PICS;
  const r = await env.ASSETS.fetch(new Request(url.origin + "/tennis_photos.json"));
  return r.ok ? (TENNIS_PICS = (await r.json()).players || {}) : {};
}
const CITO_LIVE_TTL = 5;   // free feed: at most one Cito call per 5 s, shared by every viewer
const CITO_KEEP = ["id", "matchId", "status", "bestOf", "eventName", "team1Id", "team2Id", "team1Name", "team2Name", "team1Score", "team2Score",
  "score", "currentMapScore", "currentMap", "currentRound", "roundTimeSeconds", "roundTimeLeft", "currentScoreCt", "currentScoreT",
  "ctTeam", "tTeam", "latestSnapshotAt", "liveDataAvailable", "liveSource", "availableSubresources", "teams", "maps"];

function citoJson(obj, status) {
  return new Response(JSON.stringify(obj), { status: status || 200,
    headers: { "content-type": "application/json", "Cache-Control": "public, max-age=" + CITO_LIVE_TTL } });
}

async function citoLive(env, ctx) {
  const cache = caches.default, key = new Request("https://cito-live-cache.internal/v1");
  const hit = await cache.match(key);
  if (hit) return hit;
  if (!env.CITO_API_KEY) return citoJson({ ok: false, error: "no key", matches: [] });
  let out;
  try {
    const r = await fetch(CITO + "/cs2/live", { headers: { "x-api-key": env.CITO_API_KEY, accept: "application/json",
      "user-agent": "glockys-prop-grader" } });
    if (!r.ok) {
      out = citoJson({ ok: false, error: "cito " + r.status, matches: [] });
    } else {
      const b = await r.json();
      const rows = Array.isArray(b) ? b : Array.isArray(b.data) ? b.data : (b.data && (b.data.matches || b.data.live)) || b.matches || [];
      const matches = rows.filter((m) => m && typeof m === "object").map((m) => {
        const o = {};
        for (const k of CITO_KEEP) if (m[k] !== undefined) o[k] = m[k];
        return o;
      });
      out = citoJson({ ok: true, at: new Date().toISOString(), matches });
    }
  } catch (e) {
    out = citoJson({ ok: false, error: "cito unreachable", matches: [] });
  }
  ctx.waitUntil(cache.put(key, out.clone()));
  return out;
}

// Live player stats from Cito: /cito-stats/<cito match id>?v=<round|score> -> Maps 1-2 with status, score and each player's
// kills / headshots for the map being played (Cito source "live"). 1 Cito credit per call. The page asks only when the free live
// feed shows a new round on map 1 or 2, so a call is spent per round, not per poll; every viewer shares it (cached per round),
// and one match is read at most once per CITO_STATS_MIN seconds whatever is asked.
const CITO_STATS_TTL = 600, CITO_STATS_MIN = 8;

async function citoStats(url, env, ctx) {
  const id = (url.pathname.match(/^\/cito-stats\/(cs2-match-\d{1,12})$/) || [])[1];
  if (!id) return citoJson({ ok: false, error: "bad match id", maps: [] }, 400);
  const v = String(url.searchParams.get("v") || "").replace(/[^0-9a-z|_-]/gi, "").slice(0, 40);
  const cache = caches.default, key = new Request("https://cito-stats-cache.internal/" + id + "/" + v),
    recent = new Request("https://cito-stats-cache.internal/" + id + "/recent");
  const hit = (await cache.match(key)) || (await cache.match(recent));
  if (hit) return hit;
  if (!env.CITO_API_KEY) return citoJson({ ok: false, error: "no key", maps: [] });
  let out;
  try {
    const r = await fetch(CITO + "/cs2/matches/" + id + "/maps", { headers: { "x-api-key": env.CITO_API_KEY, accept: "application/json",
      "user-agent": "glockys-prop-grader" } });
    if (!r.ok) {
      out = citoJson({ ok: false, error: "cito " + r.status, maps: [] });
    } else {
      const b = await r.json();
      const rows = Array.isArray(b) ? b : Array.isArray(b.data) ? b.data : [];
      const maps = rows.filter((m) => m && (m.mapNumber === 1 || m.mapNumber === 2)).map((m) => ({
        n: m.mapNumber, map: m.mapName || null, status: m.status || null, score: [m.team1Score ?? null, m.team2Score ?? null],
        players: (m.playerStats || []).map((p) => ({ name: p.playerName || (p.player || {}).nickname || "", team: p.teamName || "",
          kills: p.kills ?? null, hs: p.headshots ?? null })) }));
      out = citoJson({ ok: true, id, at: new Date().toISOString(), maps });
    }
  } catch (e) {
    out = citoJson({ ok: false, error: "cito unreachable", maps: [] });
  }
  out.headers.set("Cache-Control", "public, max-age=" + CITO_STATS_TTL);
  const rec = new Response(out.clone().body, out);
  rec.headers.set("Cache-Control", "public, max-age=" + CITO_STATS_MIN);
  ctx.waitUntil(Promise.all([cache.put(key, out.clone()), cache.put(recent, rec)]));
  return out;
}

// Match Centre extras from Cito: /cito-centre?a=<team1>&b=<team2>&s=<start ISO> -> map veto (picks / bans), half-time scores per
// map, and the event (stage, this bracket round, placements so far). Loaded only when someone opens a match. Every Cito read is
// edge-cached (lists 10 min, match maps 60 s live / 1 day finished, event 30 min), so a match costs a few credits once, not per viewer.
async function citoGet(env, ctx, path, ttl) {
  const cache = caches.default, key = new Request("https://cito-get-cache.internal" + path);
  const hit = await cache.match(key);
  if (hit) return hit.json();
  const r = await fetch(CITO + path, { headers: { "x-api-key": env.CITO_API_KEY, accept: "application/json", "user-agent": "glockys-prop-grader" } });
  if (!r.ok) throw new Error("cito " + r.status);
  const b = await r.json();
  ctx.waitUntil(cache.put(key, new Response(JSON.stringify(b), { headers: { "content-type": "application/json", "Cache-Control": "public, max-age=" + ttl } })));
  return b;
}
// PropLine (admin Hockey tab). Kept at the edge for `ttl` seconds so repeat views do not use up the daily requests.
const PL = { left: null, reset: 0 }, SPARE = 120; // the background collectors stop at SPARE so the tabs and the line saver always have requests left
const plRoom = () => PL.left === null || Date.now() > PL.reset * 1000 || PL.left > SPARE;
async function propLineGet(env, ctx, path, ttl) {
  const cache = caches.default, key = new Request("https://propline-cache.internal" + path);
  const hit = ttl ? await cache.match(key) : null; // ttl 0: always fresh
  if (hit) return hit.json();
  const ask = () => fetch("https://api.prop-line.com/v1" + path, { headers: { "X-API-Key": env.PROPLINE_API_KEY, accept: "application/json" }, signal: AbortSignal.timeout(25000) });
  let r = await ask();
  if ((r.status === 429 || r.status === 503) && Number(r.headers.get("retry-after")) <= 3) { await new Promise((f) => setTimeout(f, 1500)); r = await ask(); } // too many at once, not the daily limit
  if (r.headers.get("x-daily-remaining") !== null) { PL.left = Number(r.headers.get("x-daily-remaining")); PL.reset = Number(r.headers.get("x-daily-reset")) || 0; }
  if (!r.ok) throw new Error(r.status === 401 ? "it rejected the key" : r.status === 429 ? "daily limit reached" : "error " + r.status);
  const b = await r.json();
  if (ttl) ctx.waitUntil(cache.put(key, new Response(JSON.stringify(b), { headers: { "content-type": "application/json", "Cache-Control": "public, max-age=" + ttl } })));
  return b;
}
const TK_SKIP = new Set(["team", "esports", "esport", "gaming", "club", "clan", "gg"]);
const TK_ALIAS = { "1w": "1win", "betclicapogee": "betclic", "dendelecs": "dendele" };
function tk(s) {
  const k = String(s || "").toLowerCase().split(/[^a-z0-9]+/).filter((w) => w && !TK_SKIP.has(w)).join("");
  return TK_ALIAS[k] || k;
}
function teamEq(a, b) {
  a = tk(a); b = tk(b);
  if (!a || !b) return false;
  if (a === b) return true;
  const [s, l] = a.length < b.length ? [a, b] : [b, a];
  return s.length >= 4 && l.startsWith(s);
}
const rowsOf = (b) => (Array.isArray(b) ? b : Array.isArray(b && b.data) ? b.data : (b && b.data && (b.data.matches || b.data.standings)) || []);

async function citoCentre(url, env, ctx) {
  const a = url.searchParams.get("a") || "", b = url.searchParams.get("b") || "", st = url.searchParams.get("s") || "";
  if (!a || !b) return citoJson({ ok: false, error: "teams needed" }, 400);
  if (!env.CITO_API_KEY) return citoJson({ ok: false, error: "no key" });
  const cache = caches.default, key = new Request("https://cito-centre-cache.internal/" + encodeURIComponent(tk(a) + "|" + tk(b) + "|" + st.slice(0, 10)));
  const hit = await cache.match(key);
  if (hit) return hit;
  let out, ttl = 60;
  try {
    const t0 = st ? Date.parse(st) : Date.now();
    let m = null, live = false;
    for (const [path, isLive] of [["/cs2/live", true], ["/cs2/matches/upcoming?limit=100", false], ["/cs2/matches/recent?limit=100", false]]) {
      const ms = rowsOf(await citoGet(env, ctx, path, isLive ? 10 : 600));
      m = ms.find((x) => ((teamEq(x.team1Name, a) && teamEq(x.team2Name, b)) || (teamEq(x.team1Name, b) && teamEq(x.team2Name, a))) &&
        (!x.startsAt || isNaN(t0) || Math.abs(Date.parse(x.startsAt) - t0) < 36 * 3600e3));
      if (m) { live = isLive; break; }
    }
    if (!m) {
      out = citoJson({ ok: true, found: false });
    } else {
      const id = m.matchId || m.id, flip = teamEq(m.team1Name, b) && !teamEq(m.team1Name, a);
      const done = /complet|finish|ended/i.test(String(m.status || ""));
      let veto = m.vetoOrder, vetoStatus = m.vetoStatus;
      if (live && !veto) {
        const d = (await citoGet(env, ctx, "/cs2/matches/" + id, 600)).data || {};
        veto = d.vetoOrder; vetoStatus = d.vetoStatus;
      }
      let maps = [];
      if (live || done) {
        maps = rowsOf(await citoGet(env, ctx, "/cs2/matches/" + id + "/maps", done ? 86400 : 60)).map((x) => {
          const s1 = x.team1Score, s2 = x.team2Score, h1 = x.team1Halves, h2 = x.team2Halves;
          return { n: x.mapNumber, map: x.mapName, status: x.status, score: flip ? [s2, s1] : [s1, s2], halves: flip ? [h2, h1] : [h1, h2] };
        });
      }
      let event = { name: m.eventName || null, stage: m.stageName || null, id: m.eventId || null };
      if (m.eventId) {
        try {
          const br = (await citoGet(env, ctx, "/cs2/events/" + m.eventId + "/bracket", 1800)).data || {};
          for (const bk of br.bracket || []) for (const rd of bk.rounds || []) {
            if ((rd.matches || []).some((x) => x.id === id || "cs2-match-" + x.matchId === id)) {
              event.round = { bracket: bk.name || null, name: rd.name || null, matches: (rd.matches || []).filter((x) => !x.hidden).map((x) => ({
                id: x.id, status: x.matchStatus || null, start: x.startsAt || null,
                teams: (x.teams || []).map((t) => ({ name: t.name || null, score: t.score ?? null, winner: t.winner ?? null })) })) };
            }
          }
        } catch (e) { /* no bracket for this event */ }
        try {
          const sd = (await citoGet(env, ctx, "/cs2/events/" + m.eventId + "/standings", 1800)).data || {};
          event.placements = (sd.standings || []).filter((r) => r.placement).map((r) => ({ team: r.teamName, place: r.placement, from: r.placementFrom ?? null }))
            .sort((x, y) => (x.from ?? 999) - (y.from ?? 999));
          event.teams = (sd.standings || []).length;
        } catch (e) { /* no standings */ }
      }
      ttl = done ? 600 : live ? 60 : 300;
      out = citoJson({ ok: true, found: true, id, status: m.status || null, flip, vetoStatus: vetoStatus || null,
        veto: (veto || []).map((v) => ({ order: v.order, action: v.action, map: v.mapName || v.map, team: v.teamName || null, n: v.mapNumber ?? null })),
        maps, event });
    }
  } catch (e) {
    out = citoJson({ ok: false, error: "cito unreachable" });
    ttl = 30;
  }
  out.headers.set("Cache-Control", "public, max-age=" + ttl);
  ctx.waitUntil(cache.put(key, out.clone()));
  return out;
}

// lines_history.json is uploaded in pieces (split_history.mjs, Cloudflare's 25 MiB file limit). Stream the
// pieces back as the one original file, without parsing them (keeps CPU time tiny).
async function adminHistory(url, env) {
  const get = (p) => env.ASSETS.fetch(new Request(url.origin + "/hist_parts/" + p));
  const mr = await get("meta.json");
  if (!mr.ok) { // not split (older deploy): fall back to the file itself
    const res = await env.ASSETS.fetch(new Request(url.origin + "/lines_history.json"));
    const out = new Response(res.body, res); out.headers.set("Cache-Control", "no-store"); return out;
  }
  const meta = await mr.json();
  const enc = new TextEncoder();
  const pre = JSON.stringify(meta.head || {}).replace(/}$/, "");
  const { readable, writable } = new TransformStream();
  (async () => {
    const w = writable.getWriter();
    try {
      await w.write(enc.encode(pre + (pre.length > 1 ? "," : "") + '"entries":['));
      for (let i = 0; i < (meta.parts || 0); i++) {
        const r = await get(i + ".part");
        if (!r.ok) throw new Error("missing part " + i);
        if (i) await w.write(enc.encode(","));
        const rd = r.body.getReader();
        for (;;) { const { done, value } = await rd.read(); if (done) break; await w.write(value); }
      }
      await w.write(enc.encode("]}"));
      await w.close();
    } catch (e) { await w.abort(e); }
  })();
  return new Response(readable, { headers: { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" } });
}

// GitHub delays scheduled Actions by hours on busy repos, so a Cloudflare Cron Trigger (wrangler.jsonc
// "triggers") starts the data jobs on time. Needs the GH_DISPATCH_TOKEN secret: a fine-grained GitHub token
// for this repo with "Actions: Read and write". Without it this does nothing and the GitHub schedules still run.
const GH_REPO = "glockypickz/Glockys-cs2-props-";
async function dispatch(env, wf) {
  const r = await fetch(`https://api.github.com/repos/${GH_REPO}/actions/workflows/${wf}/dispatches`, {
    method: "POST",
    headers: { Authorization: `Bearer ${env.GH_DISPATCH_TOKEN}`, Accept: "application/vnd.github+json",
      "User-Agent": "glocky-cron", "X-GitHub-Api-Version": "2022-11-28" },
    body: JSON.stringify({ ref: "main" }) });
  if (!r.ok) console.log("dispatch", wf, r.status, (await r.text()).slice(0, 200));
}
// Lines before each game first (they cannot be collected later), then fresh copies of the boards for the pages, then past box scores while there are requests to spare.
async function sportResults(env, ctx) { // NBA and Hockey only, own storage; reads saved copies, so it costs next to no requests
  const get = storedGet(env, (p, ttl) => propLineGet(env, ctx, p, ttl || 0));
  for (const s of ["nba", "nhl"]) { await gradeGames(s, env, get).catch((e) => console.log("grade", s, e.message)); await settleGames(s, env).catch((e) => console.log("settle", s, e.message)); }
}
async function propLineJobs(env, ctx) {
  const live = (p, ttl) => propLineGet(env, ctx, p, ttl || 0), get = savingGet(env, live), log = (n) => (e) => console.log(n, e.message), until = async (k) => Number(await env.WINS.get(k)) * 1000 > Date.now();
  await saveHockeyLines(env, get).catch(log("hockey lines"));
  await saveNbaLines(env, get).catch(log("nba lines"));
  if (!env.WINS || (await until("pl:out"))) return; // the last requests of the day belong to the line saver
  const some = () => PL.left === null || Date.now() > PL.reset * 1000 || PL.left > 40;
  if (some()) await saveTennisLines(env, live).catch(log("tennis lines"));
  await projectTennis(env, (p, ttl) => citoGet(env, ctx, p, ttl)).catch(log("tennis projections")); // Cito, not PropLine
  if (new Date().getUTCMinutes() % 30 < 10) await settleTennis(env, (p, ttl) => citoGet(env, ctx, p, ttl)).catch(log("tennis results"));
  await refreshBoards(env, get, Date.now(), some).catch(log("boards"));
  if (!some()) return void (await env.WINS.put("pl:out", String(PL.reset)));
  if (await until("pl:low")) return;
  const nb = await updateGames(env, live, Date.now(), plRoom).catch(log("nba teams"));
  if (plRoom() && !(nb && nb.todo && nb.todo.length) && new Date().getUTCMinutes() % 30 < 10) await updateShots(env, live).catch(log("hockey teams")); // one catch-up at a time, hockey twice an hour: storage writes are limited too
  if (!plRoom()) await env.WINS.put("pl:low", String(PL.reset));
}
async function cronJobs(event, env) {
  if (!env.GH_DISPATCH_TOKEN) return;
  const d = new Date(event.scheduledTime), m = d.getUTCMinutes(), h = d.getUTCHours();
  const jobs = [];
  if (event.cron === "*/10 * * * *") jobs.push("games.yml");
  if (event.cron === "*/10 * * * *" && (m === 10 || m === 40)) jobs.push("lines.yml");   // every 30 minutes, :10 and :40
  if (event.cron === "*/10 * * * *" && m === 30 && h % 5 === 0) jobs.push("results.yml"); // every 5 hours
  await Promise.all(jobs.map((w) => dispatch(env, w).catch((e) => console.log("dispatch", w, e.message))));
}

export default {
  async scheduled(event, env, ctx) {
    ctx.waitUntil(cronJobs(event, env));
    ctx.waitUntil(propLineJobs(env, ctx).catch((e) => console.log("propline", e.message)).then(() => (env.WINS && env.PROPLINE_API_KEY ? sportResults(env, ctx) : null))); // separate from the CS2 jobs
  },
  async fetch(request, env, ctx) {
    const url = new URL(request.url);
    // Beta login (beta_auth.js). Off / fail-open unless the BETA KV binding + SESSION_SECRET exist and the owner turned the gate on.
    // Push notifications (push.js) and support chat (support_api.js): owner side first, then the shared /auth/* API.
    if (isPushAdminPath(url.pathname)) return handlePushAdmin(request, env, url, KEY_HASH);
    if (isSupportAdminPath(url.pathname)) return handleSupportAdmin(request, env, url, KEY_HASH, ctx);
    if (url.pathname.startsWith("/auth/")) return handleAuth(request, env, url, KEY_HASH);
    if (url.pathname === "/login") return env.ASSETS.fetch(new Request(url.origin + "/beta-login", request));
    if (url.pathname === "/beta-admin.html") return Response.redirect(url.origin + "/beta-admin", 302);
    const blocked = await gate(request, env, url, KEY_HASH);
    if (blocked) return blocked;
    if (url.pathname.startsWith("/push/")) return handlePush(request, env, url, KEY_HASH);
    if (url.pathname.startsWith("/support/")) return handleSupport(request, env, url, KEY_HASH, ctx);
    if (isAskPath(url.pathname)) return handleAsk(request, env, url, KEY_HASH);
    if (url.pathname === "/admin/nba") return handleNba(request, env, KEY_HASH, storedGet(env, (p, ttl) => propLineGet(env, ctx, p, ttl)), Date.now(),
      () => env.ASSETS.fetch(new Request(url.origin + "/nba_players.json")).then(async (r) => (r.ok ? (await r.json()).players || {} : {})));
    if (url.pathname === "/admin/hockey") return handleHockey(request, env, KEY_HASH, storedGet(env, (p, ttl) => propLineGet(env, ctx, p, ttl)), Date.now(),
      () => env.ASSETS.fetch(new Request(url.origin + "/hockey_players.json")).then(async (r) => (r.ok ? (await r.json()).players || {} : {})));
    if (url.pathname === "/admin/tennis") return handleTennis(request, env, KEY_HASH, (p, ttl) => citoGet(env, ctx, p, ttl), Date.now(), () => tennisPhotos(env, url),
      () => env.ASSETS.fetch(new Request(url.origin + "/tennis_picks.json")).then((r) => (r.ok ? r.json() : null)));
    if (url.pathname === "/tennis_picks.json") return new Response("Not found", { status: 404 }); // admin only, through /admin/tennis
    if (isWinsPath(url.pathname)) return handleWins(request, env, url, KEY_HASH);
    if (isSlipPath(url.pathname)) return handleSlip(request, env, url, KEY_HASH);
    if (url.pathname.startsWith("/live/")) return live(url, ctx);
    if (url.pathname === "/cito-live") return citoLive(env, ctx);
    if (url.pathname.startsWith("/cito-stats/")) return citoStats(url, env, ctx);
    if (url.pathname === "/cito-centre") return citoCentre(url, env, ctx);
    if (url.pathname.startsWith("/hist_parts/")) return new Response("Not found", { status: 404, headers: { "Cache-Control": "no-store" } });
    if (url.pathname === "/lines_history.json" || url.pathname === "/tune_report.json") {
      // Admin only: the admin key header (as before) or a logged-in admin account / admin session cookie.
      const sent = String(request.headers.get("X-Admin-Key") || "").trim();
      const ok = (sent.length > 0 && (await sha256(sent)) === KEY_HASH) || !!(await isAdmin(request, env, KEY_HASH));
      if (!ok) return new Response("Not found", { status: 404, headers: { "Cache-Control": "no-store" } });
      if (url.pathname === "/lines_history.json") return adminHistory(url, env);
      const res = await env.ASSETS.fetch(new Request(url.origin + url.pathname));
      const out = new Response(res.body, res);
      out.headers.set("Cache-Control", "no-store");
      return out;
    }
    return env.ASSETS.fetch(request);
  },
};
