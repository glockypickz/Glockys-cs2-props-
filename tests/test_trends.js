// Trends on the Lines tab. Run: node tests/test_trends.js
var T = require("../trends.js"), fs = require("fs"), path = require("path"), failed = 0;
function check(n, c) { console.log((c ? "  ok  " : "  FAIL  ") + n); if (!c) failed++; }
function mk(vals, x) { return vals.map(function (v, i) { return Object.assign({ date: "2026-11-" + String(28 - i).padStart(2, "0"), opp: i % 2 ? "A" : "B", ev: i < 12 ? "lan" : "online", kills: v, hs: null }, x); }); }
var vals = []; for (var i = 0; i < 20; i++) vals.push(i % 4 === 0 ? 40 : 25); // 15 of 20 under 32.5
var t = T.find(mk(vals), "kills", 32.5, {}), l20 = t.filter(function (x) { return x.key === "l20"; })[0];
check("15 of 20 under", l20 && l20.pick === "UNDER" && l20.hit === 15 && l20.n === 20 && l20.avg === 28.8);
check("no trend when it is even", T.find(mk(vals.map(function (v, i) { return i % 2 ? 40 : 25; })), "kills", 32.5, {}).length === 0);
check("too few matches gives nothing", T.find(mk([20, 20, 20, 20, 20]), "kills", 32.5, {}).length === 0);
check("the match day itself never counts", T.find(mk(vals), "kills", 32.5, { before: "2026-11-15" }).every(function (x) { return x.key !== "l20"; }));
check("a tie is not a hit", T.find(mk(vals.map(function () { return 30; })), "kills", 30, {}).length === 0);
check("missing headshots are skipped", T.find(mk(vals), "hs", 10, {}).length === 0);
check("LAN matches only when the match is LAN", T.find(mk(vals), "kills", 32.5, { ev: "lan" }).some(function (x) { return x.key === "ev" && x.n === 12 && /LAN/.test(x.label); }) && !t.some(function (x) { return x.key === "ev"; }));
check("against this team", T.find(mk(vals), "kills", 32.5, { same: function (o) { return o === "A"; } }).some(function (x) { return x.key === "h2h" && x.hit === 10; }));
check("15 of 20 ranks over 7 of 10", T.score({ hit: 15, n: 20 }) > T.score({ hit: 7, n: 10 }));
var html = fs.readFileSync(path.join(__dirname, "../index.html"), "utf8");
check("loaded before app.js", html.indexOf('src="trends.js"') > -1 && html.indexOf('src="trends.js"') < html.indexOf('src="app.js"'));
if (failed) { console.log(failed + " failed"); process.exit(1); } console.log("all passed");
