// Slip reader: parsing, fuzzy matching, and grading use our data / shared grader, not a model.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import * as L from "../ask_lookup.js";
import * as S from "../slip_reader.js";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const require = createRequire(import.meta.url);
globalThis.GPModel = require(join(root, "model.js"));

const playersRaw = JSON.parse(readFileSync(join(root, "players.json"), "utf8"));
const strength = JSON.parse(readFileSync(join(root, "team_strength.json"), "utf8"));
const games = JSON.parse(readFileSync(join(root, "games.json"), "utf8"));

function storeWithLines(extraLines) {
  return L.makeStore({
    players: playersRaw,
    strength,
    games,
    lines: { lines: extraLines || [] }
  });
}

test("parses period, stat, side, and book labels", () => {
  assert.equal(S.periodOf("MAPS 1-2"), "Maps 1-2");
  assert.equal(S.periodOf("Map 1"), "Map 1");
  assert.equal(S.periodOf("maps 1 and 2"), "Maps 1-2");
  assert.equal(S.parseStat("Headshots"), "hs");
  assert.equal(S.parseStat("kills"), "kills");
  assert.equal(S.parseStat("points"), null);
  assert.equal(S.parseSide("UNDER"), "under");
  assert.equal(S.parseSide("Over"), "over");
  assert.equal(S.parseBook("prize picks"), "PrizePicks");
  assert.equal(S.parseBook("Underdog Fantasy"), "Underdog");
});

test("parseExtracted keeps only visible fields and flags non-prop legs", () => {
  const got = S.parseExtracted({
    readable: true,
    cs2: true,
    book: "PrizePicks",
    entry: 25,
    payout: 90,
    picks: [
      { player: "EliGE", stat: "kills", line: 35.5, period: "Maps 1-2", side: "over" },
      { player: "Someone", stat: "points", line: 24.5, side: "under" },
      { player: "", stat: "kills", line: 10 }
    ]
  });
  assert.equal(got.book, "PrizePicks");
  assert.equal(got.entry, 25);
  assert.equal(got.picks[0].stat, "kills");
  assert.equal(got.picks[0].side, "over");
  assert.equal(got.picks[1].error, "not a CS2 kills or headshots prop");
  assert.equal(got.picks[2].error, "missing player");
});

test("fuzzyFindPlayer matches typoed names and misses unknown ones", () => {
  const store = storeWithLines([]);
  const exact = S.fuzzyFindPlayer(store, "EliGE", "");
  assert.equal(exact.player && exact.player.name, "EliGE");
  assert.equal(exact.match, "exact");

  const typo = S.fuzzyFindPlayer(store, "EL1GE", "");
  assert.equal(typo.player && typo.player.name, "EliGE");
  assert.equal(typo.match, "fuzzy");

  const miss = S.fuzzyFindPlayer(store, "ZzNotARealPlayer", "");
  assert.equal(miss.player, null);
});

test("matchPick fills board line and opponent when the prop is on the board", () => {
  const store = storeWithLines([
    { player: "EliGE", team: "Liquid", stat: "kills", line: 35.5, period: "Maps 1-2", opponent: "FaZe", book: "PrizePicks", odds: -137 }
  ]);
  const m = S.matchPick(store, S.normalizePick({ player: "EliGE", stat: "kills", period: "Maps 1-2", side: "over" }, {}));
  assert.equal(m.player, "EliGE");
  assert.equal(m.line, 35.5);
  assert.equal(m.opponent, "FaZe");
  assert.equal(m.book, "PrizePicks");
  assert.equal(m.error, null);
});

test("gradePicks uses gradeIntent (current letters) and agrees or disagrees with the slip side", () => {
  const store = storeWithLines([
    { player: "EliGE", team: "Liquid", stat: "kills", line: 35.5, period: "Maps 1-2", opponent: "FaZe", book: "PrizePicks" }
  ]);
  const p = L.findPlayer(store, "EliGE", "");
  assert.ok(p);
  const baseline = L.gradeIntent({ player: p, stat: "kills", line: 35.5, period: "Maps 1-2", opp: "FaZe" }, store);
  assert.equal(baseline.missing, false);
  assert.equal(baseline.model, globalThis.GPModel.VERSION);

  const withUs = S.gradePicks(store, [{
    player: "EliGE", stat: "kills", line: 35.5, period: "Maps 1-2", side: baseline.pick.toLowerCase(), opponent: "FaZe", book: "PrizePicks"
  }])[0];
  assert.equal(withUs.error, null);
  assert.equal(withUs.grade.grade, baseline.grade);
  assert.equal(withUs.grade.pick, baseline.pick);
  assert.equal(withUs.grade.proj, baseline.proj);
  assert.equal(withUs.verdict, "agree");

  const against = S.gradePicks(store, [{
    player: "EliGE", stat: "kills", line: 35.5, period: "Maps 1-2",
    side: baseline.pick === "OVER" ? "under" : "over",
    opponent: "FaZe", book: "PrizePicks"
  }])[0];
  assert.equal(against.verdict, "disagree");
  assert.equal(against.like, false);
});

test("unmatched and non-CS2 picks stay skipped in the summary", () => {
  const store = storeWithLines([]);
  const results = S.gradePicks(store, [
    { player: "ZzNobody", stat: "kills", line: 20.5, side: "over", period: "Maps 1-2" },
    { player: "EliGE", stat: "points", line: 24.5, side: "over" }
  ]);
  assert.ok(results[0].error);
  assert.ok(results[1].error);
  const sum = S.summarizeSlip(results, { book: "Underdog" });
  assert.equal(sum.total, 2);
  assert.equal(sum.graded, 0);
  assert.equal(sum.skipped, 2);
  assert.ok(sum.weakest);
  assert.equal(sum.book, "Underdog");
});

test("parseGeminiJson accepts fenced JSON and rejects junk", () => {
  const ok = S.parseGeminiJson("```json\n{\"readable\":true,\"cs2\":true,\"picks\":[]}\n```");
  assert.equal(ok.readable, true);
  assert.equal(S.parseGeminiJson("not json"), null);
});


test("slip grading uses a player's current team after a roster move (FL1T / PARIVISION vs FlyQuest)", () => {
  const store = storeWithLines([
    { player: "FL1T", team: "PARIVISION", stat: "Kills", line: 35.5, period: "Maps 1-2", opponent: "FlyQuest", book: "PrizePicks", starts_at: "2026-11-28T00:00:00Z" },
    { player: "jks", team: "FlyQuest", stat: "Kills", line: 28.5, period: "Maps 1-2", opponent: "PARIVISION", book: "PrizePicks", starts_at: "2026-11-28T00:00:00Z" }
  ]);
  store.games = (store.games || []).concat([
    { id: 139999, start: "2026-11-28T00:00:00.000+00:00", team1: "FlyQuest", team2: "PARIVISION", status: "upcoming", ev: "lan" }
  ]);
  const flit = store.players.find((p) => /fl1t/i.test(p.name));
  assert.ok(flit, "FL1T is in our data");
  // Simulate a stale stored team after the move to PARIVISION.
  flit.team = "Virtus.pro";
  delete flit._currentTeam;
  delete store._boardTeams;

  assert.equal(L.currentTeam(store, flit), "PARIVISION");
  const byTeam = L.findPlayer(store, "FL1T", "PARIVISION");
  assert.ok(byTeam, "findPlayer still finds FL1T when asking for the current team");
  assert.equal(byTeam.name, "FL1T x LUKOIL");

  const extracted = S.parseExtracted({
    readable: true, cs2: true, book: "PrizePicks",
    picks: [
      { player: "FL1T", stat: "kills", line: 35.5, period: "Maps 1-2", side: "over", opponent: "FlyQuest" },
      { player: "jks", stat: "kills", line: 28.5, period: "Maps 1-2", side: "under", opponent: "PARIVISION" }
    ]
  });
  const graded = S.gradePicks(store, extracted.picks);
  const a = graded[0], b = graded[1];
  assert.equal(a.pick.player, "FL1T x LUKOIL");
  assert.equal(a.pick.team, "PARIVISION");
  assert.equal(a.pick.opponent, "FlyQuest");
  assert.ok(!a.error, a.error);
  assert.ok(a.grade, "FL1T leg should grade");
  assert.equal(b.pick.player, "jks");
  assert.equal(b.pick.team, "FlyQuest");
  assert.equal(b.pick.opponent, "PARIVISION");
  assert.ok(!b.error, b.error);
  assert.ok(b.grade, "jks leg should grade");
});

test("current team is inferred from recent logs and teammates when the board is empty", () => {
  const store = storeWithLines([]);
  const flit = store.players.find((p) => /fl1t/i.test(p.name));
  assert.ok(flit);
  const real = flit.team;
  flit.team = "Virtus.pro";
  delete flit._currentTeam;
  delete store._boardTeams;
  const cur = L.currentTeam(store, flit);
  // Teammates who logged the same recent match should still be on PARIVISION.
  assert.equal(cur, "PARIVISION", "got " + cur + " (stored field was stale, live field is " + real + ")");
});
