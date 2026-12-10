"""Team strength (grader.TEAM_STR / model.js TEAM_STR) and the per-stat defense switch (OPP_ADJ_STAT).
Hermetic: local files only (players.json, team_strength.json in the repo). Needs node."""
import json, os, random, subprocess, sys, unittest

ROOT = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..")
sys.path.insert(0, ROOT)
import grader
from grader import Grader, load_players, load_strength

JS = r"""
const M=require(process.argv[1]+'/model.js');const fs=require('fs');const cases=JSON.parse(fs.readFileSync(0,'utf8'));
const raw=JSON.parse(fs.readFileSync(process.argv[1]+'/players.json','utf8'));const d=M.decodePlayers(raw);
let S=null;try{S=JSON.parse(fs.readFileSync(process.argv[1]+'/team_strength.json','utf8'))}catch(e){}
const ctx=M.build(d.players,null,S,d.ranks||{});
const find=(n,t)=>d.players.find(p=>p.name===n&&p.team===t);
const out=cases.map(c=>{const p=find(c.name,c.team);if(!p)return null;
 const r=M.grade(ctx,p,c.st,c.line,c.opp,{team:c.team,before:c.before,period:'Maps 1-2',teamStr:c.ts,oppAdj:false});
 return r?{proj:r.proj,pick:r.pick,grade:r.grade,ts:r.teamStr||null}:null});
process.stdout.write(JSON.stringify({TS:M.TEAM_STR,OAS:M.OPP_ADJ_STAT,out:out}));
"""


def js(cases):
    r = subprocess.run(["node", "-e", JS, ROOT], input=json.dumps(cases), capture_output=True, text=True, check=True)
    return json.loads(r.stdout)


class TeamStrength(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        d = load_players(os.path.join(ROOT, "players.json"))
        cls.G = Grader(d["players"], d.get("ranks") or {}, strength=load_strength(os.path.join(ROOT, "team_strength.json")))
        cls.P = d["players"]

    def test_constants_match(self):
        j = js([])
        self.assertEqual(j["TS"], grader.TEAM_STR)
        self.assertEqual(j["OAS"], grader.OPP_ADJ_STAT)
        for st in ("kills", "hs"):
            self.assertTrue(0.0 <= grader.TEAM_STR[st] <= 0.15)

    def test_python_js_agree_with_team_strength_on(self):
        rnd = random.Random(3)
        cases = []
        for p in rnd.sample([p for p in self.P if len(p.get("logs") or []) >= 30], 60):
            lg = sorted(p["logs"], key=lambda l: l["date"])
            l = lg[len(lg) // 2 + rnd.randrange(len(lg) // 3)]
            st = rnd.choice(["kills", "hs"])
            cases.append({"name": p["name"], "team": p["team"], "opp": l["opp"], "before": l["date"], "st": st,
                          "line": rnd.choice([28.5, 32.5, 36.5]) if st == "kills" else rnd.choice([14.5, 17.5, 20.5]), "ts": rnd.choice([0.0, 0.06, 0.12])})
        jo = js(cases)["out"]
        bad = n = 0
        for c, j in zip(cases, jo):
            p = next(x for x in self.P if x["name"] == c["name"] and x["team"] == c["team"])
            r = self.G.grade(p, c["st"], c["line"], c["opp"], c["team"], before=c["before"], period="Maps 1-2", opp_adj=False, team_str=c["ts"])
            if (r is None) != (j is None):
                bad += 1; continue
            if r is None:
                continue
            n += 1
            # the base projection can differ by a 0.1 rounding step between the two files on old dates (pre-existing);
            # what this test pins is that the team-strength step itself is the same
            bad += abs(r["proj"] - j["proj"]) > 0.11
            if c["ts"]:
                self.assertIsNotNone(r.get("team_str"))
                self.assertAlmostEqual(r["team_str"]["pwin"], j["ts"]["pwin"], places=3)
        self.assertGreater(n, 30)
        self.assertEqual(bad, 0)

    def test_favourite_gets_more_underdog_less(self):
        G = self.G
        p, opp = next((x, l["opp"]) for x in self.P if len(x.get("logs") or []) >= 30 for l in x["logs"]
                      if abs(G.pwin(x["team"], l["opp"]) - 0.5) > 0.15)
        r0 = self.G.grade(p, "kills", 30.5, opp, p["team"], period="Maps 1-2", opp_adj=False, team_str=0.0)
        r1 = self.G.grade(p, "kills", 30.5, opp, p["team"], period="Maps 1-2", opp_adj=False, team_str=0.1)
        pw = r1["team_str"]["pwin"]
        self.assertAlmostEqual(r1["team_str"]["mult"], 1 + 0.1 * (2 * pw - 1), places=3)
        self.assertEqual(r1["v1"]["proj"] > r0["v1"]["proj"], pw > 0.5)

    def test_hs_defense_off(self):
        self.assertEqual(grader.OPP_ADJ_STAT["hs"], 0.0)
        G = self.G
        p = next(x for x in self.P if len(x.get("logs") or []) >= 60)
        o = G.opp_adjust(p["name"], p["team"], p["logs"][0]["opp"], "hs", p["logs"][0]["date"] + "T12:00:00Z", tier="T1")
        self.assertEqual(o["mult"], 1.0)


if __name__ == "__main__":
    unittest.main()
