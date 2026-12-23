import test from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { handleHockey, gameRow, propRows, boxRow, context, fullName, age } from "../hockey_api.js";
import { due, saveHockeyLines, savedSummary, savedPage } from "../hockey_lines.js";
const H = createRequire(import.meta.url)("../hockey.js");
const KEY = "k", HASH = createHash("sha256").update(KEY).digest("hex"), env = { PROPLINE_API_KEY: "secret-x" }, NOW = Date.parse("2026-12-23T02:00:00Z");
const req = (qs, key = KEY) => new Request("https://x.test/admin/hockey?" + qs, { headers: key ? { "X-Admin-Key": key } : {} });
const G = { status: "final", season: "2026-27", season_type: "regular", commence_time: "2026-12-22T03:00:00Z", is_home: false, home_score: 4, away_score: 1, team_abbr: "CAR", opponent: "Vegas Golden Knights", opponent_abbr: "VGK", stats: { shots_on_goal: 3, points_nhl: 1, time_on_ice: 20.5 } };

test("customers are refused before PropLine is called", async () => {
  let n = 0;
  for (const k of [null, "bad"]) for (const d of ["home", "props&id=1035247", "search&q=abc", "player&id=nhl:8478403", "vs&id=nhl:8478403&opp=ANA", "ctx&id=1035247", "box&id=1032322", "saved", "export"]) assert.equal((await handleHockey(req("do=" + d, k), env, HASH, async () => { n++; return {}; })).status, 403);
  assert.equal(n, 0);
});
test("missing key, bad ids and a dead API give clear errors, and never the key", async () => {
  const no = async () => { throw new Error("error 500"); };
  assert.equal((await handleHockey(req("do=home"), {}, HASH, no)).status, 503);
  for (const d of ["player&id=../x", "props&id=a", "ctx&id=a", "box&id=../1", "vs&id=nhl:8478403&opp=a%26b"]) assert.equal((await handleHockey(req("do=" + d), env, HASH, no)).status, 400);
  const r = await handleHockey(req("do=home"), env, HASH, no); assert.equal(r.status, 502); assert.ok(!(await r.text()).includes("secret-x"));
});
test("a game is read from the player's side; preseason, live and no-ice-time games are left out", () => {
  const r = gameRow(G); assert.deepEqual([r.won, r.me, r.op, r.sog, r.pts, r.g, r.goalie], [false, 1, 4, 3, 1, null, false]);
  assert.equal(gameRow({ ...G, is_home: null }).won, null);
  assert.equal(gameRow({ ...G, season_type: "preseason" }), null); assert.equal(gameRow({ ...G, status: "in_progress" }), null);
  assert.equal(gameRow({ ...G, stats: { time_on_ice: 0 } }), null);
  assert.equal(gameRow({ ...G, stats: { saves: 0, shots_against: 0, time_on_ice: 3 } }).goalie, true);
});
test("props: Over and Under join up, demons stay separate, suspended and period lines are dropped", () => {
  const o = (name, point, t, x = {}) => ({ name, description: "A B", player_id: "nhl:8478403", point, dfs_odds_type: t, ...x }), m = (x) => ({ key: "player_shots_on_goal", ...x });
  const rows = propRows({ bookmakers: [{ key: "prizepicks", markets: [m({ outcomes: [o("Over", 2.5, "standard"), o("Under", 2.5, "standard")] }), m({ outcomes: [o("Over", 3.5, "demon")] }), m({ suspended_at: "x", outcomes: [o("Over", 9, "standard")] }), m({ period: "p1", outcomes: [o("Over", .5, "standard")] })] },
    { key: "underdog", markets: [m({ outcomes: [o("Over", 2.5, null, { payout_multiplier: 1.34 })] })] }] });
  assert.equal(rows.length, 3);
  assert.deepEqual(rows.map((r) => [r.book, r.line, r.kind, r.over, r.under]), [["prizepicks", 2.5, "standard", 1, 1], ["prizepicks", 3.5, "demon", 1, null], ["underdog", 2.5, "standard", 1.34, null]]);
});
test("names and ages", () => {
  assert.equal(fullName({ name: "C. McDavid", known_names: ["c. mcdavid", "connor mcdavid"] }), "Connor McDavid"); assert.equal(fullName({ name: "Jack Eichel" }), "Jack Eichel");
  assert.equal(age("1996-12-24", NOW), 29); assert.equal(age("1996-12-23", NOW), 30); assert.equal(age("", NOW), null);
});
test("windows and hit counts: ties do not count as over or under", () => {
  const g = [["26", true], ["26", false], ["25", true]].map(([season, home], i) => ({ season, home, sog: i + 1 }));
  assert.equal(H.cut(g, "szn").length, 2); assert.equal(H.cut(g, "home").length, 1); assert.equal(H.cut(g, "l10").length, 3);
  assert.deepEqual(H.hits(g, "sog", 2), { o: 1, u: 1, p: 1, n: 3 });
});
test("server file is not public and the tab is admin only", () => {
  const root = new URL("../", import.meta.url), a = readFileSync(new URL("app.js", root), "utf8");
  assert.match(readFileSync(new URL(".assetsignore", root), "utf8"), /^hockey_api\.js$/m); assert.match(readFileSync(new URL(".assetsignore", root), "utf8"), /^hockey_lines\.js$/m); assert.match(a, /tab==='hockey'\)&&!shadowOK\(\)/); assert.match(a, /shadowOK\(\)\?\[.*'hockey'/);
});

const SK = (n, toi, sog = 2, fo = 1) => [n, toi, sog, 0, fo], ids = (k) => "nhl:84784" + (10 + k);
const team = (skip = []) => Object.fromEntries(Array.from({ length: 12 }, (_, k) => [ids(k), SK("P" + k, 20 - k, 2, 1)]).filter(([i]) => !skip.includes(i)));
const boxes = (n, skip) => Array.from({ length: n }, (_, k) => ({ id: String(k), date: "d" + k, teams: { ANA: team(skip), ["X" + k]: {} } }));
const POS = Object.fromEntries(Object.keys(team()).map((i) => [i, "C"]));
test("a top player out adds minutes, coming back takes them away, and long absences change nothing", () => {
  const T = { dressed: null, inj: [{ id: ids(0), out: true }] }, b = boxes(15), base = H.project(b, "ANA", H.dressed({ dressed: null, inj: [] }, b, "ANA", {}), POS).rows, hurt = H.project(b, "ANA", H.dressed(T, b, "ANA", {}), POS).rows;
  assert.equal(hurt[ids(0)], undefined); for (const i in hurt) assert.ok(hurt[i].toi > base[i].toi, i);
  const back = H.project(b, "ANA", H.dressed(T, b, "ANA", { [ids(0)]: true }), POS).rows; assert.equal(back[ids(3)].toi, base[ids(3)].toi);
  const gone = boxes(15, [ids(0)]), r = H.project(gone, "ANA", H.dressed(T, gone, "ANA", {}), POS).rows; assert.equal(r[ids(3)].open, 0);
});
test("a confirmed lineup beats the injury report, and a tap beats both", () => {
  const b = boxes(9), T = { dressed: [ids(0), ids(1)], inj: [{ id: ids(0), out: true }] };
  assert.deepEqual(Object.keys(H.dressed(T, b, "ANA", {})), [ids(0), ids(1)]); assert.deepEqual(Object.keys(H.dressed(T, b, "ANA", { [ids(1)]: false })), [ids(0)]);
  assert.equal(H.abbr(b), "ANA"); assert.equal(H.abbr([]), "");
});
test("box scores: goalies and players who did not dress are left out; unfinished games are refused", () => {
  const st = (id, t, v) => ({ player_id: id, player_name: "N", team_abbr: "ANA", stat_type: t, stat_value: v });
  const d = { id: 5, status: "final", commence_time: "x", stats: [st("nhl:8478403", "time_on_ice", 20), st("nhl:8478403", "shots_on_goal", 4), st("nhl:8478404", "time_on_ice", 60), st("nhl:8478404", "saves", 30), st("nhl:8478405", "time_on_ice", 0), st(null, "goals", 1)] };
  assert.deepEqual(boxRow(d).teams, { ANA: { "nhl:8478403": ["N", 20, 4, 0, 0] } }); assert.equal(boxRow({ ...d, status: "in_progress" }), null);
});
test("game context: last 15 finals before this game, day-to-day is not out, thin lineups are not trusted", () => {
  const ev = { id: 9, away_team: "A", home_team: "B", commence_time: "2026-12-26T23:00:00Z" }, sc = Array.from({ length: 20 }, (_, i) => ({ id: i, status: i === 19 ? "in_progress" : "final", home_team: "A", away_team: "C", commence_time: "2026-12-" + String(i + 1).padStart(2, "0") }));
  const [a, b] = context(ev, sc, { players: [{ team: "A", player_id: "nhl:8478403", status: "Day-To-Day", status_code: "day_to_day" }, { team: "A", player_id: "nhl:8478404", status: "Out", status_code: "out", expected_return: "2026-12-26" }] }, { games: [{ event_id: 9, teams: [{ team: "A", status: "confirmed", players: [{ player_id: "nhl:8478403", role: "active" }] }] }] });
  assert.equal(a.games.length, 15); assert.equal(a.games.at(-1), "18"); assert.deepEqual(a.inj.map((x) => [x.out, x.soon]), [[false, false], [true, true]]); assert.equal(a.dressed, null); assert.deepEqual(b.games, []);
});

test("opponent shots allowed: soft teams raise shots, tough ones lower them, and thin data changes nothing", () => {
  const g = (n, per) => Array.from({ length: n }, () => ({ teams: { ANA: {}, CAR: { a: ["x", 20, per, 0, 0] } } }));
  assert.ok(H.allowed(g(15, 34), "ANA").f > 1.05); assert.ok(H.allowed(g(15, 20), "ANA").f < 0.95); assert.equal(H.allowed(g(15, 34), "ANA").avg, 34); assert.equal(H.allowed(g(5, 34), "ANA"), null);
});
test("props go to the right team, and cities read well", () => {
  const g = { home: "New York Rangers", away: "New Jersey Devils" }; assert.equal(H.side("New Jersey", g), g.away); assert.equal(H.side("New York Rangers", g), g.home);
  assert.deepEqual(["Toronto Maple Leafs", "St. Louis Blues", "Vegas Golden Knights", "New York Islanders"].map(H.city), ["Toronto", "St. Louis", "Vegas", "New York"]);
});

const kv = () => { const m = new Map(); return { m, get: async (k) => (m.has(k) ? JSON.parse(m.get(k)) : null), put: async (k, v) => void m.set(k, v), list: async ({ prefix, limit, cursor }) => { const a = [...m.keys()].filter((k) => k.startsWith(prefix)).sort(), i = Number(cursor || 0); return { keys: a.slice(i, i + limit).map((name) => ({ name })), list_complete: i + limit >= a.length, cursor: String(i + limit) }; } }; };
const T0 = Date.parse("2026-12-26T23:00:00Z"), at = (m) => T0 + m * 6e4;
const feed = (n, o = {}) => { const c = { ev: 0, odds: [] }; const f = async (p) => { if (p.endsWith("/events")) { c.ev++; return Array.from({ length: n }, (_, i) => ({ id: 1000 + i, commence_time: "2026-12-26T23:00:00Z", home_team: "B", away_team: "A" })); } c.odds.push(p); if (o.fail) throw new Error("error 500"); return { live: !!o.live, commence_time: "2026-12-26T23:00:00Z", bookmakers: o.empty ? [] : [{ key: "prizepicks", markets: [{ key: "player_shots_on_goal", outcomes: [{ name: "Over", description: "X", player_id: "nhl:8478403", point: 2.5, dfs_odds_type: "standard" }] }] }] }; }; f.c = c; return f; };
test("line saver: a busy night is fully saved and refreshed, inside the request budget", async () => {
  const WINS = kv(), e = { WINS, PROPLINE_API_KEY: "x" }, get = feed(8); for (let m = -400; m <= 60; m += 10) await saveHockeyLines(e, get, at(m));
  const s = await savedSummary(WINS); assert.deepEqual([s.n, s.rows, s.err], [8, 8, ""]); assert.equal(get.c.odds.length, 16); assert.ok(get.c.ev <= 4);
  const pg = await savedPage(WINS, ""); assert.equal(pg.games.length, 8); assert.equal(pg.cursor, ""); for (const g of pg.games) { assert.ok(g.at < T0 && T0 - g.at <= 25 * 6e4); assert.deepEqual(g.rows[0], ["prizepicks", "nhl:8478403", "X", "", "sog", 2.5, "standard", 1, null]); }
  assert.ok([...WINS.m.keys()].every((k) => k.startsWith("hkl:")));
});
test("line saver: no key means no calls; started games, empty boards and errors save nothing and say why", async () => {
  const g0 = feed(1); assert.equal(await saveHockeyLines({ WINS: kv() }, g0, at(-20)), "off"); assert.equal(g0.c.ev, 0);
  for (const [o, msg] of [[{ live: true }, ""], [{ empty: true }, "no lines posted for A @ B"], [{ fail: true }, "lines: error 500"]]) { const WINS = kv(); await saveHockeyLines({ WINS, PROPLINE_API_KEY: "x" }, feed(1, o), at(-20)); const s = await savedSummary(WINS); assert.deepEqual([s.n, s.err], [0, msg]); }
  assert.equal(due({ games: [{ id: "1", start: "2026-12-26T23:00:00Z" }], saved: {} }, at(1)).length, 0);
});
test("line saver: a failed save is tried again next run and clears the warning; downloads page past 20 games", async () => {
  const WINS = kv(), e = { WINS, PROPLINE_API_KEY: "x" }; await saveHockeyLines(e, feed(1, { fail: true }), at(-40)); await saveHockeyLines(e, feed(1), at(-30)); const s = await savedSummary(WINS); assert.deepEqual([s.n, s.err], [1, ""]);
  for (let i = 0; i < 25; i++) await WINS.put("hkl:g:2026-12-27:" + (100 + i), JSON.stringify({ id: i, rows: [] })); const a = await savedPage(WINS, ""), b = await savedPage(WINS, a.cursor); assert.deepEqual([a.games.length, b.games.length, b.cursor], [20, 6, ""]);
});

test("goalie saves: more shots mean more saves, a good save rate helps a little, thin data gives nothing", () => {
  const g = (n, forr, ag, sv) => Array.from({ length: n }, () => ({ teams: { ANA: { a: ["x", 20, forr, 0, 0] }, CAR: { b: ["y", 20, ag, 0, 0] } }, gk: { ANA: { G: [sv, 28] } } }));
  const o = (n, forr) => Array.from({ length: n }, () => ({ teams: { VGK: { a: ["x", 20, forr, 0, 0] }, CAR: { b: ["y", 20, 27, 0, 0] } } })), S = (a, b, id = "G") => H.saves(a, "ANA", b, "VGK", id);
  const mid = S(g(15, 27, 27, 25), o(15, 27)); assert.ok(mid.sv > 23 && mid.sv < 25, mid.sv); assert.ok(S(g(15, 27, 33, 25), o(15, 27)).sv > mid.sv + 2); assert.ok(S(g(15, 27, 27, 25), o(15, 33)).sv > mid.sv + 2);
  const hot = S(g(15, 27, 27, 27), o(15, 27)).sv - mid.sv; assert.ok(hot > 0.3 && hot < 1.5, hot); assert.equal(S(g(5, 27, 27, 25), o(15, 27)), null); assert.ok(S(g(15, 27, 27, 25), o(15, 27), "new").rate === 0.892);
  assert.ok(Math.abs(H.over(24, 24) - 0.5) < 1e-6); assert.ok(Math.abs(H.over(30.8, 24) - 0.8413) < 0.001); assert.ok(Math.abs(H.over(24, 30.8) - 0.1587) < 0.001);
});
test("goalies: box scores carry saves and shots faced, and the lineup says who starts", () => {
  const st = (id, t, v) => ({ player_id: id, player_name: "N", team_abbr: "ANA", stat_type: t, stat_value: v });
  assert.deepEqual(boxRow({ id: 5, status: "final", stats: [st("nhl:1000001", "time_on_ice", 60), st("nhl:1000001", "shots_against", 30), st("nhl:1000001", "saves", 28), st("nhl:1000002", "saves", 0), st("nhl:1000002", "shots_against", 0)] }).gk, { ANA: { "nhl:1000001": [28, 30] } });
  const lu = (status) => ({ games: [{ event_id: 9, teams: [{ team: "A", status, players: [{ player_id: "nhl:1000001", player_name: "Two", position: "G", role: "active" }, { player_id: "nhl:1000002", player_name: "One", position: "G", role: "starter", status }] }] }] }), ev = { id: 9, away_team: "A", home_team: "B", commence_time: "2026-12-26T23:00:00Z" };
  assert.deepEqual(context(ev, [], null, lu("confirmed")).map((t) => t.goalie), [{ id: "nhl:1000002", name: "One", ok: true }, null]); assert.equal(context(ev, [], null, lu("expected"))[0].goalie.ok, false);
});
