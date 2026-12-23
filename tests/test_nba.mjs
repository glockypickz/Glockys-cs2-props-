import test from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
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
  assert.match(readFileSync(new URL("../.assetsignore", import.meta.url), "utf8"), /^nba_api\.js$/m); assert.match(readFileSync(new URL("../app.js", import.meta.url), "utf8"), /tab==='nba'\)&&!shadowOK\(\)/);
  assert.equal(Object.keys(N.TM).length, 30); assert.equal(N.city("Portland Trail Blazers"), "Portland"); assert.equal(N.city("Oklahoma City Thunder"), "Oklahoma City");
});
