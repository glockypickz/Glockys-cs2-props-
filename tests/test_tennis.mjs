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
