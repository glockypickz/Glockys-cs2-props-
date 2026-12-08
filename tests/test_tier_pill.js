// Event tier pill on games: Tier 1 / Tier 2 / Tier 3 next to the LAN / ONLINE pill.
// Run: node tests/test_tier_pill.js
var fs = require("fs");
var path = require("path");
var L = require("../lan_badge.js");
var failed = 0;
function check(name, cond) {
  if (cond) console.log("  ok  " + name);
  else { failed++; console.log("  FAIL  " + name); }
}

var games = [
  { id: 1, team1: "G2", team2: "Ninjas in Pyjamas", start: "2026-12-10T09:00:00Z", tournament_id: 4226, ev: "lan", tier: 1 },
  { id: 2, team1: "Butterfly", team2: "DONSTU", start: "2026-12-08T18:00:00Z", tournament_id: 5631, ev: "online", tier: 2 },
  { id: 3, team1: "OldBoys FR", team2: "B8 Academy", start: "2026-12-08T19:00:00Z", tournament_id: 6189, ev: "online", tier: 3 },
  { id: 4, team1: "FUT", team2: "Natus Vincere", start: "2026-12-10T12:00:00Z", tournament_id: 4226 },
  { id: 5, team1: "A", team2: "B", start: "2026-12-08T19:00:00Z", tournament_id: 7000, ev: "online" },
  { id: 6, team1: "C", team2: "D", start: "2026-12-08T20:00:00Z", ev: "online", tier: 7 },
  { id: 7, team1: "E", team2: "F", start: "2026-12-09T02:00:00Z", tournament_id: 6319, tier: 2 }
];

console.log("tier value");
check("1, 2, 3 are kept", L.tierOf({ tier: 1 }) === 1 && L.tierOf({ tier: 2 }) === 2 && L.tierOf({ tier: 3 }) === 3);
check("digit strings are kept", L.tierOf({ tier: "2" }) === 2);
check("missing, junk or out-of-range is unknown", L.tierOf({}) === null && L.tierOf(null) === null && L.tierOf({ tier: 7 }) === null && L.tierOf({ tier: "S" }) === null && L.tierOf({ tier: 0 }) === null);

console.log("pill html");
check("Tier 1 text and class", /class="pill ev tier t1"/.test(L.tierBadge(games[0], games)) && L.tierBadge(games[0], games).indexOf(">Tier 1</span>") > -1);
check("Tier 2 text and class", /class="pill ev tier t2"/.test(L.tierBadge(games[1], games)) && L.tierBadge(games[1], games).indexOf(">Tier 2</span>") > -1);
check("Tier 3 text and class", /class="pill ev tier t3"/.test(L.tierBadge(games[2], games)) && L.tierBadge(games[2], games).indexOf(">Tier 3</span>") > -1);
check("unknown tier shows no pill", L.tierBadge(games[4], games) === "" && L.tierBadge(games[5], games) === "");

console.log("same row as LAN / ONLINE");
var b1 = L.badge(games[0], games);
check("LAN then Tier 1", b1.indexOf(">LAN</span>") > -1 && b1.indexOf(">LAN</span>") < b1.indexOf(">Tier 1</span>"));
var b2 = L.badge(games[2], games);
check("ONLINE then Tier 3", b2.indexOf(">ONLINE</span>") > -1 && b2.indexOf(">ONLINE</span>") < b2.indexOf(">Tier 3</span>"));
var b7 = L.badge(games[6], games);
check("tier shows even when LAN/online is unknown", b7.indexOf("ONLINE") === -1 && b7.indexOf(">Tier 2</span>") > -1);
check("game badge with nothing known is empty", L.badge({ team1: "x" }, games) === "");

console.log("tournament fill, only when siblings agree");
check("game without tier gets Tier 1 from the same tournament", L.tierSetting(games[3], games) === 1);
var conflict = games.concat([{ id: 8, tournament_id: 4226, tier: 2 }]);
check("conflicting tiers on one tournament = unknown", L.tierSetting(games[3], conflict) === null);

console.log("Lines rows unchanged");
var line = { team: "Butterfly", opponent: "DONSTU", starts_at: "2026-12-08T18:00:00Z" };
var lb = L.badgeForLine(line, games, {});
check("line badge still has ONLINE", /pill ev online/.test(lb));
check("line badge has no tier pill", lb.indexOf("tier") === -1);

console.log("styles");
var css = fs.readFileSync(path.join(__dirname, "..", "styles.css"), "utf8");
check("three distinct tier colors", /\.pill\.tier\.t1\{/.test(css) && /\.pill\.tier\.t2\{/.test(css) && /\.pill\.tier\.t3\{/.test(css));

if (failed) { console.log("\n" + failed + " failed"); process.exit(1); }
console.log("\nall passed");
