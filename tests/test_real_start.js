// Site side of the start-time fix: model.js realStart / matchGame give the same answers as real_start in fetch_lines.py.
// Run: node --test tests/test_real_start.js
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const path = require("path");
const M = require(path.join(__dirname, "..", "model.js"));

const G = [
  { id: 1, start: "2026-12-04T13:00:00.000+00:00", team1: "Aurora", team2: "100 Thieves", status: "live" },
  { id: 2, start: "2026-12-04T14:20:00.000+00:00", team1: "FURIA", team2: "1win", status: "upcoming" },
];

test("a book start that is wrong is replaced by the bo3.gg start (either team order, site aliases)", () => {
  assert.equal(M.realStart("Aurora Gaming", "100 Thieves", "2026-12-04T11:30:00Z", G), Date.parse("2026-12-04T13:00:00Z"));
  assert.equal(M.realStart("1win", "FURIA", "2026-12-04T11:30:00.000Z", G), Date.parse("2026-12-04T14:20:00Z"));
});

test("same time written differently, other opponent, far apart: nothing to correct", () => {
  assert.equal(M.realStart("Aurora", "100 Thieves", "2026-12-04T13:03:00Z", G), null);
  assert.equal(M.realStart("Aurora", "NIP", "2026-12-04T11:30:00Z", G), null);
  assert.equal(M.realStart("Aurora", "100 Thieves", "2026-12-04T00:30:00Z", G), null);
  assert.equal(M.realStart("", "100 Thieves", "2026-12-04T11:30:00Z", G), null);
  assert.equal(M.realStart("Aurora", "100 Thieves", "not a date", G), null);
});

test("two different games for the same teams: not guessed", () => {
  const two = G.concat([{ id: 3, start: "2026-12-04T19:00:00.000+00:00", team1: "Aurora", team2: "100 Thieves", status: "upcoming" }]);
  assert.equal(M.realStart("Aurora", "100 Thieves", "2026-12-04T11:30:00Z", two), null);
  assert.equal(M.matchGame("Aurora", "100 Thieves", "2026-12-04T11:30:00Z", two), null);
});

test("matchGame returns the live game so the Track Record can keep it pending", () => {
  const g = M.matchGame("Aurora Gaming", "100 Thieves", "2026-12-04T11:30:00Z", G);
  assert.equal(g.status, "live");
});

test("Track Record only uses it for lines with no result yet, and only to hold a match pending (display only)", () => {
  const app = fs.readFileSync(path.join(__dirname, "..", "app.js"), "utf8");
  assert.match(app, /if\(!\(e\.result&&e\.result\.act!=null\)\)\{var rst=GPModel\.realStart\(/);
  assert.match(app, /if\(rst!=null&&rst>t\)t=rst/);
});
