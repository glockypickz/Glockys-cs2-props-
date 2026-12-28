// The CS2 Track record counts each graded pick once, from its saved result.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
const src = readFileSync(new URL("../app.js", import.meta.url), "utf8"), cut = (a, b) => src.slice(src.indexOf(a), src.indexOf(b, src.indexOf(a)));
const code = cut("function lockFirst(", "\n") + "\n" + cut("var REC_C=null;", "// Collapses each deep-dive");
const run = (HIST) => new Function("HIST", `var DB=[],TS_CACHE,NOW=()=>Date.parse("2026-12-28T18:00:00Z"),norm=s=>String(s).toLowerCase(),normStat=s=>/head/i.test(s)?"hs":/kill/i.test(s)?"kills":null,
 cday=i=>new Date(Date.parse(i)-216e5).toISOString().slice(0,10),teq=(a,b)=>norm(a)===norm(b),isCombo=n=>n.includes("+"),find=()=>null,oldG=l=>l.grade,roundsProj=()=>null,seriesFor=()=>[],GPMap1={periodOf:e=>e.period};
 ${code}; return recordData()`)(HIST);
const e = (o = {}, lock = {}, result = {}) => ({ book: "PrizePicks", player: "ace", team: "A", opponent: "B", stat: "Kills", period: "Maps 1-2", start: "2026-12-27T15:00:00Z", line: 30,
  lock: lock && { line: 29.5, proj: 32, grade: "C", pick: "OVER", ...lock }, result: result && { act: 33, outcome: "hit", ...result }, ...o });

test("a saved result counts even when the player's stats can't be found", () => {
  const R = run([e()]); assert.equal(R.rows.length, 1); assert.equal(R.rows[0].hit, true); assert.equal(R.rows[0].line, 29.5); assert.equal(R.rows[0].act, 33);
});
test("the same prop on both apps counts once, even with a slightly different start or team name", () => {
  assert.equal(run([e(), e({ book: "Underdog" }), e({ book: "Underdog", opponent: "B Team", start: "2026-12-27T15:30:00Z" })]).rows.length, 1);
});
test("a second match the same day is its own pick", () => {
  assert.equal(run([e(), e({ opponent: "C", start: "2026-12-27T19:00:00Z" }, {}, { act: 20, outcome: "miss" })]).rows.length, 2);
});
test("ungraded props, voids, pushes and picks without a result stay out", () => {
  const R = run([e({ player: "a" }, null), e({ player: "b" }, {}, { act: undefined, outcome: "void" }), e({ player: "c" }, {}, { act: 29.5, outcome: "push" }), e({ player: "d" }, {}, null), e({ player: "f", start: "2026-12-29T01:00:00Z" }, {}, null)]);
  assert.deepEqual([R.rows.length, R.ungraded, R.voids, R.pushes, R.open, R.pending], [0, 1, 1, 1, 1, 1]);
});
test("Map 1 picks are marked, so the page keeps them in their own record", () => {
  const R = run([e(), e({ period: "Map 1" })]); assert.deepEqual(R.rows.map((r) => r.period).sort(), ["Map 1", "Maps 1-2"]);
  assert.match(src, /rows=allRows\.filter\(function\(r\)\{return r\.period!=='Map 1'\}\)/);
});
test("picks from the current grader are never labeled (old)", () => {
  const f = new Function(cut("function oldG(", "\n") + "\nreturn oldG")(), v = readFileSync(new URL("../model.js", import.meta.url), "utf8").match(/VERSION='([^']+)'/)[1];
  assert.equal(f({ model: v, grade: "B" }), "B"); assert.equal(f({ grade: "B" }), "B (old)");
});
