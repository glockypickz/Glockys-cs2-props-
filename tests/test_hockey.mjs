import test from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { handleHockey, gameRow, propRows, fullName, age } from "../hockey_api.js";
const H = createRequire(import.meta.url)("../hockey.js");
const KEY = "k", HASH = createHash("sha256").update(KEY).digest("hex"), env = { PROPLINE_API_KEY: "secret-x" }, NOW = Date.parse("2026-12-23T02:00:00Z");
const req = (qs, key = KEY) => new Request("https://x.test/admin/hockey?" + qs, { headers: key ? { "X-Admin-Key": key } : {} });
const G = { status: "final", season: "2026-27", season_type: "regular", commence_time: "2026-12-22T03:00:00Z", is_home: false, home_score: 4, away_score: 1, team_abbr: "CAR", opponent: "Vegas Golden Knights", opponent_abbr: "VGK", stats: { shots_on_goal: 3, points_nhl: 1, time_on_ice: 20.5 } };

test("customers are refused before PropLine is called", async () => {
  let n = 0;
  for (const k of [null, "bad"]) for (const d of ["home", "props&id=1035247", "search&q=abc", "player&id=nhl:8478403", "vs&id=nhl:8478403&opp=ANA"]) assert.equal((await handleHockey(req("do=" + d, k), env, HASH, async () => { n++; return {}; })).status, 403);
  assert.equal(n, 0);
});
test("missing key, bad ids and a dead API give clear errors, and never the key", async () => {
  const no = async () => { throw new Error("error 500"); };
  assert.equal((await handleHockey(req("do=home"), {}, HASH, no)).status, 503);
  for (const d of ["player&id=../x", "props&id=a", "vs&id=nhl:8478403&opp=a%26b"]) assert.equal((await handleHockey(req("do=" + d), env, HASH, no)).status, 400);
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
  assert.match(readFileSync(new URL(".assetsignore", root), "utf8"), /^hockey_api\.js$/m); assert.match(a, /tab==='hockey'\)&&!shadowOK\(\)/); assert.match(a, /shadowOK\(\)\?\[.*'hockey'/);
});
