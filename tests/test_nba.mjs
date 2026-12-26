import test from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { saveNbaLines, saveHockeyLines, savedSummary, savedPage } from "../hockey_lines.js";
import * as NT from "../nba_teams.js";
import { handleNba, gameRow, propRows, context } from "../nba_api.js";
const N = createRequire(import.meta.url)("../nba.js");
const KEY = "k", HASH = createHash("sha256").update(KEY).digest("hex"), env = { PROPLINE_API_KEY: "secret-x" }, NOW = Date.parse("2026-12-23T03:20:00Z");
const req = (qs, key = KEY) => new Request("https://x.test/admin/nba?" + qs, { headers: key ? { "X-Admin-Key": key } : {} });
const G = { status: "final", season: "2026-27", season_type: "regular", commence_time: "2026-12-20T01:00:00Z", is_home: true, home_score: 128, away_score: 107, team_abbr: "DAL", opponent: "Chicago Bulls", opponent_abbr: "CHI", stats: { points: 48, rebounds: 7, assists: 8, threes: 2, steals: 3, blocks: 2, turnovers: 4, minutes: 33.45 } };

test("customers are refused before PropLine is called", async () => {
  let n = 0;
  for (const k of [null, "bad"]) for (const d of ["home", "props&id=1", "ctx&id=1007514", "search&q=abc", "player&id=nba:1642843"]) assert.equal((await handleNba(req("do=" + d, k), env, HASH, async () => { n++; return {}; })).status, 403);
  assert.equal(n, 0);
});
test("missing key, bad ids and a dead API give clear errors, and never the key", async () => {
  const no = async () => { throw new Error("error 500"); };
  assert.equal((await handleNba(req("do=home"), {}, HASH, no)).status, 503);
  for (const d of ["player&id=../x", "player&id=nhl:8478403", "props&id=a", "ctx&id=../1"]) assert.equal((await handleNba(req("do=" + d), env, HASH, no)).status, 400);
  const r = await handleNba(req("do=home"), env, HASH, no); assert.equal(r.status, 502); assert.ok(!(await r.text()).includes("secret-x"));
});
test("combos add up; preseason, live and did-not-play games are left out; a missing stat is not a zero", () => {
  const r = gameRow(G); assert.deepEqual([r.won, r.me, r.op, r.pts, r.pra, r.pr, r.pa, r.ra, r.sb, r.post], [true, 128, 107, 48, 63, 55, 56, 15, 5, false]);
  assert.equal(gameRow({ ...G, is_home: false }).won, false); assert.equal(gameRow({ ...G, is_home: null }).won, null);
  for (const x of [{ season_type: "preseason" }, { status: "in_progress" }, { stats: { minutes: 0 } }]) assert.equal(gameRow({ ...G, ...x }), null);
  assert.equal(gameRow({ ...G, stats: { minutes: 20, points: 10, rebounds: 3 } }).pra, null);
});
test("props: both sides on one row, goblins apart, Underdog payouts kept, suspended and period markets skipped", () => {
  const o = (name, point, x = {}) => ({ name, point, description: "A B", player_id: "nba:12", player_team: "Dallas Mavericks", ...x });
  const rows = propRows({ bookmakers: [{ key: "prizepicks", markets: [{ key: "player_points", outcomes: [o("Over", 20.5, { dfs_odds_type: "standard" }), o("Under", 20.5, { dfs_odds_type: "standard" }), o("Over", 15.5, { dfs_odds_type: "goblin" })] }, { key: "player_points", period: "q1", outcomes: [o("Over", 5.5)] }] },
    { key: "underdog", markets: [{ key: "player_points", outcomes: [o("Over", 21.5, { payout_multiplier: 1.1 }), o("Under", 21.5, { payout_multiplier: 0.9 })] }, { key: "player_steals", suspended_at: "x", outcomes: [o("Over", 1.5)] }] }] });
  assert.deepEqual(rows.map((r) => [r.book, r.line, r.kind, r.over, r.under]), [["prizepicks", 20.5, "standard", 1, 1], ["prizepicks", 15.5, "goblin", 1, null], ["underdog", 21.5, "standard", 1.1, 0.9]]);
  assert.equal(N.other(rows, rows[0]).line, 21.5); assert.equal(N.other(rows, rows[1]), null);
});
test("the NBA's report counts only for this game; starters show only as a full five", () => {
  const ev = { id: 7, commence_time: "2026-12-23T03:30:00Z", away_team: "Dallas Mavericks", home_team: "Golden State Warriors" }, p = (x) => ({ player_id: "nba:55", player_name: "X", team: "Dallas Mavericks", status: "Day-To-Day", official_status: "Out", ...x });
  const t = context(ev, { players: [p({ official_game_at: ev.commence_time }), p({ official_game_at: "2026-12-21T00:00:00Z" })] }, { games: [{ event_id: 7, teams: [{ team: "Golden State Warriors", status: "confirmed", players: Array.from({ length: 5 }, (_, i) => ({ player_id: "nba:9" + i, player_name: "S" + i, role: "starter" })) }] }] });
  assert.deepEqual(t[0].inj.map((i) => [i.status, i.nba]), [["Out", true], ["Day-To-Day", false]]); assert.equal(t[0].five.length, 0); assert.equal(t[1].five.length, 5); assert.equal(t[1].ok, true);
});
test("games list drops old and far-off games", async () => {
  const e = (id, t) => ({ id, commence_time: t, home_team: "H", away_team: "A" }), r = await (await handleNba(req("do=home"), env, HASH, async () => [e(303, "2026-12-24T00:00:00Z"), e(301, "2026-12-22T00:00:00Z"), e(302, "2026-12-23T01:00:00Z"), e(304, "2027-01-20T00:00:00Z")], NOW)).json();
  assert.deepEqual(r.games.map((g) => [g.id, g.live]), [["302", true], ["303", false]]);
});
test("server code stays off the public site, the tab is admin only, and all 30 teams have colors", () => {
  assert.match(readFileSync(new URL("../.assetsignore", import.meta.url), "utf8"), /^nba_api\.js$/m); assert.match(readFileSync(new URL("../.assetsignore", import.meta.url), "utf8"), /^nba_teams\.js$/m); assert.match(readFileSync(new URL("../.assetsignore", import.meta.url), "utf8"), /^past_scores\.js$/m); assert.match(readFileSync(new URL("../app.js", import.meta.url), "utf8"), /tab==='nba'\)&&!shadowOK\(\)/);
  assert.equal(Object.keys(N.TM).length, 30); assert.equal(N.city("Portland Trail Blazers"), "Portland"); assert.equal(N.city("Oklahoma City Thunder"), "Oklahoma City");
});

const boxOf = (a, b, x = {}) => ({ status: "final", stats: [a, b].flatMap((t, ti) => Array.from({ length: 8 }, (_, i) => Object.entries({ minutes: 30, points: ti ? 10 : 20, field_goals_attempted: 12, field_goals_made: 5, threes_attempted: 4, threes: 1, shot_rim_fga: 5, shot_rim_fgm: 3 }).map(([k, v]) => ({ player_id: "nba:" + (100 * NT.TEAMS.indexOf(t) + 1000 + i), team_abbr: t, stat_type: k, stat_value: v }))).flat()), ...x });
test("box scores: only complete finished games count, and defense is what the other team did", () => {
  const t = NT.boxRows(boxOf("DAL", "GSW")); assert.deepEqual(Object.keys(t), ["DAL", "GSW"]); assert.equal(Object.values(t.DAL)[0][1], 20);
  assert.equal(NT.boxRows(boxOf("DAL", "GSW", { status: "in_progress" })), null); assert.equal(NT.boxRows({ status: "final", stats: [] }), null);
  const g = (me, op) => Object.fromEntries([1, 2, 3, 4, 5].map((i) => [i, ["2026-12-0" + i, op, t[me]]])), pos = Object.fromEntries(Object.keys(t.DAL).concat(Object.keys(t.GSW)).map((p, i) => [p, "GFC"[i % 3]]));
  const T = NT.table([NT.part({ DAL: g("DAL", "GSW"), GSW: g("GSW", "DAL") }, pos)]).teams;
  assert.equal(T.DAL.off.A[1], 160); assert.equal(T.GSW.def.A[1], 160); assert.equal(T.DAL.def.A[1], 80); assert.equal(T.DAL.off.A[23], 64); assert.equal(T.DAL.off.A[24], 32); assert.equal(T.DAL.defR, undefined);
});
test("the collector reads new games once, keeps going past a bad one, and stops when requests run low", async () => {
  const kv = {}, KV = { get: async (k) => (kv[k] ? JSON.parse(kv[k]) : null), put: async (k, v) => { kv[k] = v; } }, e = { WINS: KV, PROPLINE_API_KEY: "x" }; let boxes = 0;
  const get = async (p) => { if (/scores/.test(p)) return [[1111, "final"], [2222, "final"], [3333, "scheduled"], [4444, "final"]].map(([id, status]) => ({ id, status, season_type: "regular", commence_time: "2026-12-20T00:00:00Z" })); if (/ids/.test(p)) return { players: [] }; boxes++; if (/2222/.test(p)) throw new Error("error 500"); return boxOf("DAL", "GSW"); };
  await NT.updateGames(e, get, NOW, () => false); assert.equal(boxes, 0);
  const s = await NT.updateGames(e, get, NOW); assert.deepEqual(Object.keys(s.done), ["1111", "4444"]); assert.equal(s.bad[2222], 1); assert.equal(boxes, 3);
  const g = await NT.readGame(KV, ["DAL", "GSW"]); assert.equal(g.games.DAL.length, 2); await NT.updateGames(e, get, NOW + 1000); assert.equal(boxes, 3);
  assert.equal(await NT.updateGames({}, get, NOW), "off");
});
test("grades: more minutes, a softer defense or a teammate out raise the projection; no letter on goblins or one-sided longshots", () => {
  const row = [34, 24, 7, 5, 2, 6, 9, 18, 5, 1, 1, 2, 2], h = Array(20).fill(row), lg = row.map((v) => v / 40), f = Array(12).fill(1), base = N.proj(h, lg, f, null, 2);
  const soft = f.slice(); soft[1] = 1.1; assert.ok(N.proj(h, lg, soft, null, 2).pts > base.pts); assert.ok(N.proj(h, lg, f, [30, 0, 5, 4, 0, 0, 0, 14], 2).pts > base.pts); assert.ok(N.proj(h, lg, f, null, 20).min < base.min);
  assert.ok(N.proj(h.map((r) => r.map((v, i) => (i === 12 ? 6 : v))), lg, f, null, 2).min < base.min); assert.equal(N.proj(h.slice(0, 7), lg, f, null, 2), null);
  assert.ok(Math.abs(base.twa - (base.fga - base.tpa)) < 1e-9); assert.ok(Math.abs(base.pra - base.pts - base.reb - base.ast) < 1e-9);
  assert.equal(N.grade("pts", 30, 20.5, "standard", 1, 1).pick, "OVER"); assert.equal(N.grade("pts", 12, 20.5, "standard", 1, 1).pick, "UNDER"); assert.match(N.grade("pts", 30, 20.5, "standard", 1, 1).grade, /^A/);
  assert.equal(N.grade("pts", 30, 15.5, "goblin", 1, null).grade, ""); assert.equal(N.grade("pts", 12, 20.5, "standard", 1.5, null).grade, ""); assert.equal(N.rk(1), "the most"); assert.equal(N.rk(30), "the fewest");
});

const SIM = createRequire(import.meta.url)("../sim.js");
test("simulator: the better team wins more, chances add to 100%, no ties, same seed gives the same answer", () => {
  const T = ["A", "B", "C", "D"], g = []; for (let r = 0; r < 6; r++) for (const h of T) for (const a of T) if (h !== a) g.push([h, a, h === "A" ? 125 : 110, a === "A" ? 125 : 110]);
  const m = SIM.means("nba", g, "A", "B"), s = SIM.play("nba", m, 5), z = SIM.play("nba", m, 5), y = SIM.play("nba", SIM.means("nba", g, "B", "A"), 5); assert.ok(m[0] > m[1] + 5); assert.ok(s.win[0] > 0.6 && s.win[0] < 0.95); assert.ok(y.win[1] > s.win[0]);
  assert.ok(Math.abs(s.win[0] + s.win[1] - 1) < 1e-9); assert.ok(!s.margins.includes(0)); assert.deepEqual(s.win, z.win); assert.ok(Math.abs(s.avg[0] - m[0]) < 1); assert.equal(SIM.means("nba", g.slice(0, 5), "A", "B"), null); assert.equal(SIM.means("nba", g, "A", "Z"), null);
  const h = SIM.play("nhl", [3, 3.2], 9); assert.ok(!h.margins.includes(0)); assert.ok(h.win[1] > 0.48 && h.win[1] < 0.6);
  const p = SIM.player({ pts: 24, reb: 9.5, ast: 5 }, 3), q = SIM.player({ pts: 8, reb: 2, ast: 1 }, 3); assert.ok(p.r[0][0] < 24 && p.r[0][2] > 24); assert.ok(p.dd > 0.3 && p.dd < 0.7); assert.ok(q.dd < 0.01);
});
test("simulator scores: finished regular games only, each once", async () => {
  const x = (id, o = {}) => ({ id, status: "final", season_type: "regular", home_team: "H", away_team: "A", home_score: 100, away_score: 90, ...o }), ev = { id: 1007514, home_team: "H", away_team: "A" };
  const r = await (await handleNba(req("do=sim&id=1007514"), env, HASH, async (p) => (/events/.test(p) ? [ev] : [x(1), x(1), x(2, { status: "in_progress" }), x(3, { season_type: "preseason" })]), NOW)).json(); assert.deepEqual(r.games, [["H", "A", 100, 90]]);
});

test("line saver: NBA lines save before the game, apart from hockey, and never once it has started", async () => {
  const m = new Map(), WINS = { get: async (k) => (m.has(k) ? JSON.parse(m.get(k)) : null), put: async (k, v) => void m.set(k, v), list: async ({ prefix }) => ({ keys: [...m.keys()].filter((k) => k.startsWith(prefix)).map((name) => ({ name })), list_complete: true }) }, e = { WINS, PROPLINE_API_KEY: "x" };
  const start = "2026-12-24T00:30:00Z", T = Date.parse(start), asked = []; let live = false;
  const get = async (p) => { asked.push(p); return p.endsWith("/events") ? [{ id: 777, commence_time: start, home_team: "B", away_team: "A" }] : { live, commence_time: start, bookmakers: [{ key: "prizepicks", markets: [{ key: "player_points", outcomes: ["Over", "Under"].map((name) => ({ name, point: 24.5, description: "X", player_id: "nba:12", dfs_odds_type: "standard" })) }] }] }; };
  for (let i = -120; i <= 60; i += 10) await saveNbaLines(e, get, T + i * 6e4);
  assert.ok(asked.every((p) => p.startsWith("/sports/basketball_nba/"))); assert.equal(asked.filter((p) => /odds/.test(p)).length, 2); assert.ok(asked.some((p) => /player_field_goals_attempted/.test(p)));
  assert.ok([...m.keys()].every((k) => k.startsWith("nbl:"))); const s = await savedSummary(WINS, "nba"); assert.deepEqual([s.n, s.rows, s.err], [1, 1, ""]); assert.equal((await savedSummary(WINS)).on, false);
  const g = (await savedPage(WINS, "", "nba")).games[0]; assert.deepEqual(g.rows[0], ["prizepicks", "nba:12", "X", "", "pts", 24.5, "standard", 1, 1]); assert.ok(g.at < T); assert.equal((await savedPage(WINS, "")).games.length, 0);
  const r = await (await handleNba(req("do=saved"), e, HASH, get)).json(); assert.equal(r.n, 1); assert.equal((await handleNba(req("do=export", "bad"), e, HASH, get)).status === 200, false);
  m.clear(); live = true; await saveNbaLines(e, get, T - 20 * 6e4); assert.equal((await savedSummary(WINS, "nba")).n, 0); assert.equal(await saveNbaLines({ WINS }, get, T), "off");
});

test("roles: ranked by shots, traded players left out, and with/without splits need three games each", () => {
  const row = (min, fga, ast = 2, reb = 3, tpa = 2, pts = 10) => [min, pts, reb, ast, 1, tpa, 4, fga, 2, 1, 0, 1, 2], g = Array.from({ length: 12 }, (_, k) => [String(k), "2026-12-01", "X", { star: row(36, k < 8 ? 18 : 24, 8, 4, 5, k < 8 ? 24 : 32), ...(k < 8 ? { two: row(33, 14, 2, 11) } : {}), three: row(30, 11, 2, 3, 8), four: row(26, 8), bench: row(8, 2), gone: row(35, 30) }]);
  const R = N.roles(g, (i) => i !== "gone"); assert.equal(R.gone, undefined); assert.deepEqual(["star", "two", "three", "four", "bench"].map((i) => R[i].job), ["Main scorer", "Second option", "Third option", "Role player", "Deep bench"]);
  assert.deepEqual(["star", "two", "three", "four"].map((i) => R[i].type), ["Playmaker", "Big man", "Shooter", ""]); assert.ok(R.star.share > 0.2 && R.star.share < 0.3); assert.equal(R.star.m5, 36);
  const s = N.split(R, "star", "two"); assert.deepEqual([s[0].n, s[1].n, s[0].v[1], s[1].v[1]], [8, 4, 18, 24]); assert.equal(N.split(R, "star", "three"), null);
});

test("saved boards: pages read the copy, Refresh asks PropLine, started games keep their last lines", async () => {
  const PS = await import("../prop_store.js"), now = Date.parse("2026-12-24T18:00:00Z"), kv = {}, asked = [];
  const env = { PROPLINE_API_KEY: "x", WINS: { get: async (k, t) => (k in kv ? (t === "json" ? JSON.parse(kv[k]) : kv[k]) : null), put: async (k, v) => void (kv[k] = v) } };
  let line = 20.5, start = "2026-12-24T23:00:00Z";
  const live = async (p) => { asked.push(p); if (/broken/.test(p)) throw new Error("error 500"); return { live: false, commence_time: start, junk: "x", bookmakers: [{ key: "prizepicks", markets: [{ key: "player_points", outcomes: [{ name: "Over", point: line, description: "A", player_id: "nba:1", extra: 1 }] }] }] }; };
  const P = "/sports/basketball_nba", path = PS.oddsPath(P, "77", { player_points: 1 }), page = PS.storedGet(env, live, now), pt = (d) => d.bookmakers[0].markets[0].outcomes[0].point;
  await page(path, 300); line = 21.5; const info = {}; assert.equal(pt(await page(path, 300, info)), 20.5); assert.equal(info.at, now); assert.equal(asked.length, 1);
  assert.equal(pt(await page(path, 300, {}, true)), 21.5); assert.equal(pt(await page(path, 300)), 21.5); assert.equal(asked.length, 2); assert.ok(!/junk|extra/.test(Object.values(kv).join()));
  line = 9.5; await PS.savingGet(env, live, Date.parse("2026-12-24T23:05:00Z"))(path); assert.equal(pt(await page(path, 300)), 21.5);
  const g = [{ id: "1", start: "2026-12-24T19:30:00Z" }, { id: "2", start: "2026-12-24T18:40:00Z" }, { id: "3", start: "2026-12-25T06:30:00Z" }, { id: "4", start: "2026-12-24T17:00:00Z" }, { id: "5", start: "2026-12-26T18:00:00Z" }];
  assert.deepEqual(PS.due("nba", g, {}, now).map((x) => x[0]), ["inj", "lu", "1", "3"]);
  assert.deepEqual(PS.due("nba", g, { nbainj: now - 20 * 6e4, nbalu: now - 31 * 6e4, nba1: now - 60 * 6e4, nba3: now - 3 * 36e5 }, now).map((x) => x[0]), ["lu", "1"]);
  kv["nbl:state"] = JSON.stringify({ games: g }); const n = asked.length; assert.equal(await PS.refreshBoards(env, PS.savingGet(env, live, now), now), 4); assert.equal(asked.length, n + 4); assert.equal(await PS.refreshBoards(env, PS.savingGet(env, live, now), now), 0);
  assert.equal(await PS.refreshBoards(env, live, now + 9 * 36e5, () => false), 0);
});
test("a busy day of saved boards stays far under the request limit", async () => {
  const PS = await import("../prop_store.js"), day = Date.parse("2026-12-26T00:00:00Z"), mk = (n, d) => Array.from({ length: n }, (_, i) => ({ id: d + "0" + i, start: new Date(day + d * 864e5 + (i % 4) * 45 * 6e4).toISOString() }));
  let total = 0; for (const [sport, n] of [["nba", 12], ["nhl", 10]]) { const t = {}, G = mk(n, 0).concat(mk(n, 1), mk(n, 2)); for (let m = 0; m < 1440; m += 10) for (const [k] of PS.due(sport, G, t, day + m * 6e4).slice(0, 6)) { t[sport + k] = day + m * 6e4; total++; } }
  console.log("busy day requests", total); assert.ok(total < 330, String(total));
});
test("Show grades now: loads only the two teams, 8 a call, and the matchup can be graded without the collector", async () => {
  const NT = await import("../nba_teams.js"), kv = {}, asked = [], KV = { get: async (k) => (k in kv ? JSON.parse(kv[k]) : null), put: async (k, v) => void (kv[k] = v) };
  const past = []; for (let i = 0; i < 14; i++) { const d = "2026-12-" + String(1 + i).padStart(2, "0") + "T00:00:00Z"; past.push({ id: "1" + (10 + i), date: d, h: "DAL", a: "UTA" }, { id: "2" + (10 + i), date: d, h: "BOS", a: "GSW" }, { id: "3" + (10 + i), date: d, h: "MIA", a: "CHI" }); }
  const line = (id, t, s) => Object.entries({ minutes: 34, points: 20, rebounds: 6, assists: 4, threes: 2, threes_attempted: 6, field_goals_made: 8, field_goals_attempted: 16, free_throws_attempted: 4, steals: 1, blocks: 1, turnovers: 2, personal_fouls: 2 }).map(([k, v]) => ({ player_id: id, team_abbr: t, stat_type: k, stat_value: v }));
  const get = async (p) => { const id = p.match(/events\/(\d+)/)[1], g = past.find((x) => x.id === id); asked.push(id); return { id, status: "final", commence_time: g.date, stats: [g.h, g.a].flatMap((t, k) => Array.from({ length: 9 }, (_, i) => line("nba:" + (NT.TEAMS.indexOf(t) * 100 + i + 1), t)).flat()) }; };
  const ev = { id: "77", commence_time: "2026-12-24T01:00:00Z" }, two = ["DAL", "GSW"]; let k = 0, r; do { r = await NT.quickLoad(KV, get, ev, two, past, k++); } while (r.more);
  assert.equal(k, 3); assert.equal(asked.length, 24); assert.ok(asked.every((x) => /^[12]/.test(x))); assert.equal(r.bad, 0); assert.ok(Object.keys(kv).every((x) => x.startsWith("nbt:q:77:")));
  const pos = {}; for (let t = 0; t < 30; t++) for (let i = 0; i < 9; i++) pos["nba:" + (t * 100 + i + 1)] = ["Guard", "Forward", "Center"][i % 3];
  const st = await NT.addQuick(KV, await NT.readGame(KV, two), "77", two, pos); assert.deepEqual(two.map((a) => st.games[a].length), [12, 12]); assert.ok(st.quick && st.table.lg && st.table.lg.G.length > 5); assert.ok(st.games.DAL[0][1] < st.games.DAL[11][1]);
});

test("results: grades lock before the start, settle once from saved box scores, and use only their own storage", async () => {
  const R = await import("../sport_results.js"), m = new Map(), KV = { get: async (k, t) => (m.has(k) ? JSON.parse(m.get(k)) : null), put: async (k, v) => void m.set(k, v), list: async ({ prefix }) => ({ keys: [...m.keys()].filter((k) => k.startsWith(prefix)).map((name) => ({ name })) }) };
  const row = (min, pts) => { const r = NT.COL.map(() => 1); r[0] = min; r[1] = pts; r[7] = 14; r[5] = 5; r[6] = 6; return r; }, past = (op, base) => Object.fromEntries(Array.from({ length: 12 }, (_, i) => ["9" + (10 + i), ["2026-12-" + String(1 + i).padStart(2, "0") + "T01:00:00Z", op, Object.fromEntries(Array.from({ length: 9 }, (_, j) => ["nba:" + (base + j), row(32, 20)]))]]));
  const sh = {}; for (const [a, b, n] of [["DAL", "GSW", 1000], ["GSW", "DAL", 2000]]) (sh[NT.TEAMS.indexOf(a) % 6] ||= {})[a] = past(b, n);
  const ids = { players: [1000, 2000].flatMap((n) => Array.from({ length: 9 }, (_, j) => ({ player_id: "nba:" + (n + j), name: "P" + (n + j), position: ["Guard", "Forward", "Center"][j % 3], team_abbr: n === 1000 ? "DAL" : "GSW" }))) }, pos = Object.fromEntries(ids.players.map((p) => [p.player_id, p.position]));
  for (const i in sh) { m.set("nbt:g:" + i, JSON.stringify(sh[i])); m.set("nbt:p:" + i, JSON.stringify(NT.part(sh[i], pos))); } m.set("nbt:i", JSON.stringify({ at: 0, todo: [], done: {}, bad: {} }));
  const start = "2026-12-26T01:00:00Z", T = Date.parse(start), env = { WINS: KV, PROPLINE_API_KEY: "x" }, get = async (p) => (/ids$/.test(p) ? ids : /injuries$/.test(p) ? { players: [] } : { games: [] });
  m.set("nbl:state", JSON.stringify({ games: [{ id: "77", start, home: "Golden State Warriors", away: "Dallas Mavericks" }], saved: { 77: T - 2e6 } }));
  const L = (b, i, line, kind = "standard") => [b, "nba:" + i, "P" + i, "Dallas Mavericks", "pts", line, kind, 1, 1]; m.set("nbl:g:2026-12-25:77", JSON.stringify({ start, rows: [L("prizepicks", 1000, 12.5), L("prizepicks", 1001, 28.5), L("prizepicks", 1002, 12.5), L("prizepicks", 1003, 9.5, "goblin"), L("underdog", 1000, 12.5)] }));
  assert.equal(await R.gradeGames("nba", env, get, T - 40 * 6e4), 0); assert.equal(await R.gradeGames("nba", env, get, T + 6e4), 0); assert.equal(await R.gradeGames("nba", env, get, T - 20 * 6e4), 1); assert.equal(await R.gradeGames("nba", env, get, T - 10 * 6e4), 0);
  const f = JSON.parse(m.get("nbr:g:2026-12-25:77")); assert.deepEqual(f.rows.map((r) => [r[1], r[6]]), [["nba:1000", "O"], ["nba:1001", "U"], ["nba:1002", "O"], ["nba:1000", "O"]]);
  assert.equal(await R.settleGames("nba", env, T + 200 * 6e4), 0); assert.equal((await R.readResults(KV, "nba")).waiting, 1);
  const none = async () => { throw new Error("asked"); }, bp = await (await handleNba(req("do=best"), env, HASH, none, T - 6e5)).json(), good = f.rows.filter((r) => /^(A|B)/.test(r[8])); assert.ok(good.length); assert.equal(bp.total, 1); assert.equal(bp.picks.length, good.length);
  const bh = createRequire(import.meta.url)("../hockey.js").kit.bestHtml(bp, "prizepicks", T - 6e5, { at: "data-nb", SN: { pts: "Points" }, tm: (n) => [n], lg: "NBA" }); assert.match(bh, /1 of 1 game graded/); assert.ok(/data-nb="open"/.test(bh) && !/data-hk|NaN|undefined|NHL/.test(bh));
  const i = NT.TEAMS.indexOf("DAL") % 6, j = NT.TEAMS.indexOf("GSW") % 6; sh[i].DAL["77"] = [start, "GSW", { "nba:1000": row(30, 25), "nba:1001": row(30, 31) }]; sh[j].GSW["77"] = [start, "DAL", { "nba:2000": row(30, 9) }]; m.set("nbt:g:" + i, JSON.stringify(sh[i])); m.set("nbt:g:" + j, JSON.stringify(sh[j])); m.set("nbt:i", JSON.stringify({ at: 0, todo: [], done: { 77: start }, bad: {} }));
  assert.equal(await R.settleGames("nba", env, T + 200 * 6e4), 1); assert.equal(await R.settleGames("nba", env, T + 300 * 6e4), 0);
  const r = await R.readResults(KV, "nba"), d = r.days["2026-12-25"]; assert.equal(r.waiting, 0); assert.deepEqual([d.prizepicks.all, d.prizepicks.o, d.underdog.all], [[1, 1], { O: [1, 0], U: [0, 1] }, [1, 0]]);
  assert.equal((await R.readResults(KV, "nba", "2026-12-25")).games[0].rows[2][10], "dnp"); assert.ok([...m.keys()].every((k) => /^nb[tlr]:/.test(k)));
});
test("customers: no NBA or NHL data without an admin login, and the home card is only a sign", async () => {
  for (const q of ["home", "best", "props&id=1", "results", "results&day=2026-12-25", "load&id=1", "export"]) assert.equal((await handleNba(req("do=" + q, "wrong"), { PROPLINE_API_KEY: "x" }, HASH, async () => { throw new Error("asked"); })).status, 403);
  const a = readFileSync(new URL("../app.js", import.meta.url), "utf8"), c = a.slice(a.indexOf("function soonCard"), a.indexOf("function viewDash")); assert.ok(/BETA/.test(c) && !/data-act|href|button|fetch/.test(c)); assert.match(readFileSync(new URL("../.assetsignore", import.meta.url), "utf8"), /^sport_results\.js$/m);
});

test("results page: real percentages, right totals, plain text when empty", () => {
  const K = createRequire(import.meta.url)("../hockey.js").kit, d = { all: [3, 1], e: 2.4, g: { B: [2, 1], C: [1, 0] }, s: { pts: [3, 1] }, o: { O: [3, 1] } }, o = (res) => ({ S: { res, book: "prizepicks" }, at: "data-nb", SN: { pts: "Points" }, tm: (n) => [n] });
  const h = K.resHtml(o({ days: { "2026-12-25": { prizepicks: d }, "2026-12-26": { prizepicks: d } }, waiting: 0 })); assert.ok(!/NaN|undefined/.test(h)); assert.match(h, /6–2/); assert.match(h, /75%/); assert.match(h, /60%<small>grader expected/); assert.match(K.resHtml(o({ days: {}, waiting: 2, picks: 90 })), /No finished games yet.*2 games \(90 picks\)/);
});
