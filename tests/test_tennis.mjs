import test from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { handleTennis, matchRow, propRow, photoOf } from "../tennis_api.js";
const KEY = "k", HASH = createHash("sha256").update(KEY).digest("hex"), env = { CITO_API_KEY: "x" }, NOW = Date.parse("2026-12-22T12:00:00Z");
const req = (qs, key = KEY) => new Request("https://x.test/admin/tennis?" + qs, { headers: key ? { "X-Admin-Key": key } : {} });
const M = { id: "m1", match_date: "2026-11-22", tournament_name: "Finals", surface: "Hard", best_of: 3, outcome: "COMPLETED", winner_id: "atp_1", player1: { id: "atp_2", name: "B", rank: 9 }, player2: { id: "atp_1", name: "A", rank: 1 },
  sets: [{ player1_games: 6, player2_games: 4 }, { player1_games: 6, player2_games: 7 }, { player1_games: 8, player2_games: 10, is_super_tiebreak: true }],
  stats: { player1: { aces: 3, double_faults: 1, break_points_converted: 2 }, player2: { aces: 11, double_faults: 4, break_points_converted: 1, break_points_saved: 2, break_points_faced: 5, first_serves_won: 30, second_serves_won: 9 } } };

test("customers are refused before Cito is called", async () => {
  let n = 0;
  for (const k of [null, "bad"]) for (const d of ["home", "search&q=abc", "player&id=atp_1", "h2h&a=atp_1&b=atp_2"]) assert.equal((await handleTennis(req("do=" + d, k), env, HASH, async () => { n++; return {}; })).status, 403);
  assert.equal(n, 0);
});
test("a match is read from the right player's side", () => {
  const a = matchRow(M, "atp_1"), b = matchRow(M, "atp_2");
  assert.deepEqual([a.won, a.score, a.gw, a.tg, a.sets, a.aces, a.df, a.bp, a.opp.name, a.opp.rank], [true, "4-6 7-6 10-8", 11, 23, 3, 11, 4, 1, "B", 9]);
  assert.deepEqual([a.sw, a.s2, a.bs, a.bf, b.bf], [30, 9, 2, 5, null]);
  assert.deepEqual([b.won, b.score, b.gw, b.tg, b.aces], [false, "6-4 6-7 8-10", 12, 23, 3]);
});
test("retired, doubles, foreign and stat-less matches", () => {
  assert.equal(matchRow({ ...M, outcome: "RETIRED" }, "atp_1").done, false);
  assert.equal(matchRow({ ...M, is_doubles: true }, "atp_1"), null);
  assert.equal(matchRow(M, "atp_9"), null);
  const r = matchRow({ ...M, stats: null }, "atp_1"); assert.equal(r.aces, null); assert.equal(r.gw, 11);
});
test("player pages stay inside the 90-day window; older rows only when there is nothing recent", async () => {
  const calls = [], get = (items) => async (p) => { calls.push(p); return p.includes("/matches") ? { items: p.includes("date_from") ? items : [M] } : { player_name: "A", surface_splits: {} }; };
  let d = await (await handleTennis(req("do=player&id=atp_1"), env, HASH, get([M]), NOW)).json();
  assert.equal(d.old, false); assert.equal(calls.filter((c) => c.includes("/matches")).length, 1);
  const from = calls.find((c) => c.includes("date_from")).match(/date_from=([\d-]+)/)[1]; assert.ok(NOW - Date.parse(from) < 90 * 864e5);
  d = await (await handleTennis(req("do=player&id=atp_1"), env, HASH, get([]), NOW)).json();
  assert.equal(d.old, true); assert.equal(d.matches.length, 1);
});
test("bad ids never reach Cito, and Cito errors are reported", async () => {
  const boom = async () => { throw new Error("cito 429"); };
  assert.equal((await handleTennis(req("do=player&id=../account"), env, HASH, boom)).status, 400);
  assert.equal((await handleTennis(req("do=h2h&a=atp_1&b=atp_1"), env, HASH, boom)).status, 400);
  assert.equal((await handleTennis(req("do=player&id=atp_1"), env, HASH, boom)).status, 502);
  const h = await (await handleTennis(req("do=home"), env, HASH, boom)).json(); assert.equal(h.propsOk, false);
});
test("props", () => {
  assert.equal(propRow({ player_name: "A", line: 0.5, market: "aces", provider: "underdog" }).line, 0.5);
  assert.equal(propRow({ player_name: "A", market: "aces" }), null);
});

test("photos: any word order and accents, never a same-name player of another age", () => {
  const all = { "aliassime auger felix": ["https://u/f.jpg", 2000, "Ann", "CC BY-SA 4.0", "https://c/f"] };
  assert.deepEqual(photoOf(all, "F\u00e9lix Auger-Aliassime", 26.3, NOW), ["https://u/f.jpg", "Ann", "CC BY-SA 4.0", "https://c/f"]);
  assert.ok(photoOf(all, "Auger Aliassime Felix", null, NOW));
  assert.equal(photoOf(all, "Felix Auger Aliassime", 40, NOW), null);
  assert.equal(photoOf(all, "constructor", null, NOW), null); assert.equal(photoOf(null, "x"), null);
});
test("the page still works when the photo list cannot be read", async () => {
  const get = async (p) => (p.includes("/matches") ? { items: [M] } : { player_name: "A", surface_splits: {} });
  const r = await handleTennis(req("do=player&id=atp_1"), env, HASH, get, NOW, async () => { throw new Error("no"); });
  assert.equal(r.status, 200); assert.equal((await r.json()).pic, null);
});
test("winner picks: only through the admin route, started matches drop off, missing file is fine", async () => {
  const P = (h) => ({ id: "x" + h, start: new Date(NOW + h * 36e5).toISOString(), p: 0.6, p1: { id: "atp_1", name: "A" }, p2: { id: "atp_2", name: "B" } });
  const go = async (picks) => (await handleTennis(req("do=home"), env, HASH, async () => ({}), NOW, async () => ({}), picks)).json();
  assert.deepEqual((await go(async () => ({ picks: [P(-9), P(3)], recent: [], record: {} }))).winners.picks.map((p) => p.id), ["x3"]);
  assert.equal((await go(async () => { throw new Error("no"); })).winners, undefined);
});

test("PropLine board: regular lines only, saved privately, pages ask nobody", async () => {
  const T = await import("../tennis_props.js"), now = Date.parse("2026-12-26T18:00:00Z"), kv = {}, KV = { get: async (k) => (kv[k] ? JSON.parse(kv[k]) : null), put: async (k, v) => { kv[k] = v; } };
  const o = (n, who, pt, t) => ({ name: n, description: who, point: pt, dfs_odds_type: t }), mk = (pt, start = "2026-12-27T16:30:00Z", live = false) => [{ id: "11", home_team: "Ann B", away_team: "Cy D", commence_time: start, live, tournament: "Cup", bookmakers: [
    { key: "prizepicks", markets: [{ key: "player_games_won", outcomes: [o("Over", "Ann B", pt, "standard"), o("Under", "Ann B", pt, "standard")] }, { key: "player_games_won", outcomes: [o("Over", "Cy D", 9.5, "demon")] }, { key: "h2h", outcomes: [o("Over", "Cy D", 1, null)] }] },
    { key: "underdog", markets: [{ key: "total_sets", outcomes: [o("Over", "Cy D", 2.5, null)] }] }, { key: "sleeper", markets: [{ key: "total_sets", outcomes: [o("Over", "Cy D", 2.5, null)] }] }] }];
  let n = 0, pt = 12.5, bad = false; const env2 = { ...env, WINS: KV, PROPLINE_API_KEY: "x" }, get = async (p) => { n++; assert.equal(p, T.PATH); if (bad) throw new Error("down"); return mk(pt); };
  assert.equal(await T.saveTennisLines(env2, get, now), 2); assert.equal(await T.saveTennisLines(env2, get, now + 600e3), "wait"); assert.equal(n, 1);
  pt = 13.5; assert.equal(await T.saveTennisLines(env2, get, now + 180 * 6e4), 2); assert.equal(n, 2);
  const day = JSON.parse(kv["tnl:d:2026-12-27"])["11"]; assert.deepEqual(day.rows["prizepicks|Ann B|games_won"], [12.5, 13.5, now, now + 180 * 6e4]); assert.ok(!JSON.stringify(kv).includes("9.5"));
  bad = true; assert.equal(await T.saveTennisLines(env2, get, now + 360 * 6e4), "error"); assert.equal(JSON.parse(kv["tnl:board"]).props.length, 2); assert.equal(await T.saveTennisLines(env2, get, now + 370 * 6e4), "wait");
  const asked = [], home = async (at) => (await handleTennis(req("do=home"), env2, HASH, async (p) => { asked.push(p); return {}; }, at)).json(), h = await home(now + 370 * 6e4);
  assert.equal(h.props.length, 2); assert.equal(h.propsOk, true); assert.equal(h.props[0].opp, "Cy D"); assert.ok(!("p1" in h.props[0])); assert.ok(h.propsAt && !asked.some((p) => /props/.test(p)));
  await home(now + 2000 * 6e4); assert.ok(asked.some((p) => /props/.test(p))); // an old copy is not trusted: back to Cito
  assert.equal(T.readBoard(mk(1.5, "2026-12-26T17:00:00Z"), now).length + T.readBoard(mk(1.5, undefined, true), now).length, 0);
});

test("projections: sane maths, blank stats are unknown, calls reach the page", async () => {
  const M = await import("../tennis_model.js"), J = await import("../tennis_proj.js"), sum = (d) => d.reduce((a, b) => a + b, 0), flat = M.profile([]);
  const e = M.project({ tour: "ATP", surface: "Hard", z: 0, a: flat, b: flat }), f = M.project({ tour: "ATP", surface: "Hard", z: 2, a: flat, b: flat }); assert.ok(Math.abs(e.win - .5) < 1e-3 && f.win > .8);
  for (const d of [e.total_games, e.sets_played, e.tiebreakers_played, e.a.games_won, e.a.aces, e.b.break_points_won]) assert.ok(Math.abs(sum(d) - 1) < .01);
  assert.ok(M.mean(f.total_games) < M.mean(e.total_games) && M.mean(f.a.games_won) > M.mean(f.b.games_won) && M.mean(f.a.break_points_won) > M.mean(f.b.break_points_won));
  const row = { tour: "ATP", surface: "Hard", sp: 80, spw: 50, osp: 80, ospw: 50, ace: 12, df: 2, oace: 4 }; assert.equal(M.profile([row, row]).ace, M.profile([row, row, { ...row, ace: null }]).ace);
  assert.ok(M.call(e, "a", "total_games", 20.5).toss && !M.call(f, "a", "games_won", 8.5).toss); assert.equal(M.call(f, "a", "games_won", 8.5).pick, "O"); assert.equal(M.call(e, "a", "nothing", 1), null);
  const now = Date.parse("2026-12-26T18:00:00Z"), start = "2026-12-27T16:30:00Z", kv = { "tnl:board": JSON.stringify({ at: now, next: now, props: [{ id: "1", p1: "Cy Dee", p2: "Ann Bo", player: "Ann Bo", opp: "Cy Dee", market: "games_won", line: 9.5, book: "prizepicks", start, event: "Six Kings Slam" }, { id: "2", p1: "No One", p2: "At All", player: "At All", market: "aces", line: 3.5, book: "underdog", start }] }) };
  const KV = { get: async (k) => (kv[k] ? JSON.parse(kv[k]) : null), put: async (k, v) => { kv[k] = v; } }, env2 = { ...env, WINS: KV }, asked = [], el = (o) => ({ overall: o, hard: o, matches_rated: 90 });
  const st = (a) => ({ serve_points: 80, service_points_won: 50, aces: a, double_faults: 2 }), hist = (id) => ({ items: Array.from({ length: 8 }, () => ({ tour: "ATP", surface: "Hard", outcome: "COMPLETED", winner_id: id, player1: { id }, player2: { id: "x" }, stats: { player1: st(5), player2: st(3) } })) });
  const get = async (p) => { asked.push(p); return /upcoming/.test(p) ? { items: [{ scheduled_at: start, tour: "ATP", surface: "Hard", best_of: 3, tournament_name: "Six Kings Slam", player1: { id: "atp_1", name: "Ann Bo", elo: el(2200) }, player2: { id: "atp_2", name: "Cy Dee", elo: el(1900) } }] } : /atp_1/.test(p) ? hist("atp_1") : hist("atp_2"); };
  assert.equal(await J.projectTennis(env2, get, now), 2); assert.equal(asked.length, 3); assert.equal(await J.projectTennis(env2, get, now + 6e5), 0); assert.equal(asked.length, 3);
  const h = await (await handleTennis(req("do=home"), env2, HASH, async () => ({}), now)).json(), [x, y] = h.props; assert.equal(x.call.pick, "O"); assert.equal(x.pid, "atp_1"); assert.equal(x.ex, 1); assert.ok(x.call.p > .55 && x.call.m > 9.5); assert.equal(y.why, "no match"); assert.ok(!y.call);
});

test("results: checked against the real match, retirements left out, only calls from before the start", async () => {
  const X = await import("../tennis_results.js"), { createRequire } = await import("node:module"), start = "2026-12-27T16:30:00Z", T0 = Date.parse(start), H = 36e5, kv = {}, KV = { get: async (k) => (kv[k] ? JSON.parse(kv[k]) : null), put: async (k, v) => { kv[k] = v; } }, env2 = { ...env, WINS: KV };
  const pf = { n: 9, style: 0, ace: 1, df: 1, ret: 1 }, inp = (at, ids) => ({ at, start, names: ["Ann Bo", "Cy Dee"], ids, tour: "ATP", surface: "Hard", bo: 3, z: 2, a: pf, b: pf, ex: 0 }), rows = { "prizepicks|Ann Bo|games_won": [9.5, 9.5, 1, 2], "prizepicks|Cy Dee|aces": [4.5, 5.5, 1, 2], "underdog|Ann Bo|total_games": [21.5, 21.5, 1, 2] };
  const mt = (o) => ({ p1: "Ann Bo", p2: "Cy Dee", start, rows, ...o }); kv["tnl:d:2026-12-27"] = JSON.stringify({ 1: mt({ in: inp(T0 - H, ["atp_1", "atp_2"]) }), 2: mt({ in: inp(T0 - H, ["atp_3", "atp_4"]) }), 3: mt({ in: inp(T0 + H, ["atp_5", "atp_6"]) }), 4: mt({ in: inp(T0 - H, ["atp_7", "atp_8"]) }) });
  const g = (a, b) => ({ player1_games: a, player2_games: b }), res = (a, b, outcome) => ({ match_date: "2026-12-27", outcome, winner_id: a, player1: { id: b }, player2: { id: a }, sets: [g(3, 6), g(6, 7)], stats: { player1: { aces: 7 }, player2: { aces: 2 } } }); let asked = 0;
  const get = async (p) => { asked++; return { items: /atp_1\//.test(p) ? [res("atp_1", "atp_2", "COMPLETED")] : /atp_3\//.test(p) ? [res("atp_3", "atp_4", "RETIREMENT")] : [] }; };
  assert.equal(await X.settleTennis(env2, get, T0 + H), 0); assert.equal(asked, 0); assert.equal(await X.settleTennis(env2, get, T0 + 3 * H), 1); assert.equal(asked, 3); assert.equal(await X.settleTennis(env2, get, T0 + 3.5 * H), 0); assert.equal(asked, 3);
  const f = JSON.parse(kv["tnl:d:2026-12-27"]); assert.deepEqual([f[1].done, f[2].done, f[3].done, f[4].done], [1, 2, -1, undefined]); assert.deepEqual(f[1].res.map((r) => r[10]), [13, 7, 22]); assert.equal(f[1].res[1][5], 5.5);
  const go = async (s) => (await handleTennis(req("do=results" + s), env2, HASH, async () => { throw new Error("asked"); }, T0 + 4 * H)).json(), all = await go(""), day = await go("&day=2026-12-27");
  assert.deepEqual(all.days["2026-12-27"].prizepicks.g.Strong, [1, 0]); assert.equal(all.waiting, 1); assert.equal(day.games.length, 3); assert.equal((await handleTennis(req("do=results", "bad"), env2, HASH, get)).status, 403);
  const V = createRequire(import.meta.url)("../tennis.js"); Object.assign(V.state, { res: all, rday: day, rd: "2026-12-27" }); const h = V.resHtml(); assert.match(h, /By strength/); assert.match(h, /Ann Bo vs Cy Dee/); assert.match(h, /Won, 13/); assert.match(h, /Not counted/); assert.doesNotMatch(h, /NaN|undefined|letter|box score/);
});
