"""Hockey (or, run with "nba", NBA) player photos and basics for the admin Hockey tab: Wikidata (matched on the NHL's own player id, never on a name) + Wikimedia
Commons (openly licensed picture, author, licence). Writes hockey_players.json: {"players": {"<nhl id>": [thumb or null, birth date,
author, licence, file page, country code, position, name]}}. Licences ask for credit: the tab shows it. Nothing to do with CS2."""
import json, sys, time, urllib.parse

from tennis_photos import clean, post

SPARQL = """SELECT ?id ?en ?mul ?img ?dob ?pos ?sport ?iso WHERE { ?p wdt:P3522 ?id; wdt:P569 ?dob. FILTER(YEAR(?dob) >= 1984)
 OPTIONAL { ?p wdt:P18 ?img } OPTIONAL { ?p wdt:P413 ?q. ?q rdfs:label ?pos. FILTER(LANG(?pos) = "en") }
 OPTIONAL { ?p wdt:P1532/wdt:P297 ?sport } OPTIONAL { ?p wdt:P27/wdt:P297 ?iso }
 OPTIONAL { ?p rdfs:label ?en. FILTER(LANG(?en) = "en") } OPTIONAL { ?p rdfs:label ?mul. FILTER(LANG(?mul) = "mul") } }"""
POS = [("goal", "Goalie"), ("defen", "Defense"), ("cent", "Center"), ("left w", "Left wing"), ("right w", "Right wing"), ("wing", "Wing"), ("forward", "Forward")]


def position(s, pos=None):
    s = (s or "").lower()
    return next((v for k, v in pos or POS if k in s), "")


NBA_POS = [("point", "Guard"), ("shooting", "Guard"), ("guard", "Guard"), ("small f", "Forward"), ("power f", "Forward"), ("forward", "Forward"), ("cent", "Center")]


def people(rows, pos=None):
    """nhl id -> {dob, img, pos, iso, name}. Two countries or two positions listed means we do not know which: left blank."""
    out = {}
    for r in rows:
        g = lambda k: (r.get(k) or {}).get("value", "")
        if not g("id").isdigit() or len(g("dob")) < 10:
            continue
        o = out.setdefault(g("id"), {"dob": g("dob")[:10], "img": "", "pos": set(), "sport": set(), "iso": set(), "name": g("en") or g("mul")})
        o["img"] = o["img"] or urllib.parse.unquote(g("img").rsplit("/", 1)[-1]).replace("_", " ")
        for k, v in (("pos", position(g("pos"), pos)), ("sport", g("sport")), ("iso", g("iso"))):
            if v:
                o[k].add(v)
    one = lambda s: next(iter(s)) if len(s) == 1 else ""
    for o in out.values():
        o["pos"], o["iso"] = one(o["pos"]), one(o.pop("sport")) or one(o["iso"])
    return out


def main(sport="hockey"):
    nba = sport == "nba"
    query = SPARQL.replace("P3522", "P3647") if nba else SPARQL  # P3647: NBA.com player id
    ppl = people(post("https://query.wikidata.org/sparql", {"query": query, "format": "json"})["results"]["bindings"], NBA_POS if nba else POS)
    files = sorted({o["img"] for o in ppl.values() if o["img"]}); info = {}
    for i in range(0, len(files), 50):
        q = post("https://commons.wikimedia.org/w/api.php", {"action": "query", "format": "json", "formatversion": 2, "prop": "imageinfo", "iiprop": "url|extmetadata",
                 "iiurlwidth": 250, "iiextmetadatafilter": "Artist|LicenseShortName", "titles": "|".join("File:" + f for f in files[i:i + 50])})
        for p in q.get("query", {}).get("pages", []):
            ii = (p.get("imageinfo") or [{}])[0]; m = ii.get("extmetadata") or {}
            lic = clean((m.get("LicenseShortName") or {}).get("value"))
            if ii.get("thumburl") and lic:
                info[p["title"][5:]] = [ii["thumburl"].split("?")[0], clean((m.get("Artist") or {}).get("value")), lic, ii.get("descriptionurl", "")]
        time.sleep(0.5)
    out = {}
    for k, o in sorted(ppl.items()):
        f = info.get(o["img"]) or [None, "", "", ""]
        out[k] = [f[0], o["dob"]] + f[1:] + [o["iso"], o["pos"], o["name"]]
    pics = sum(1 for v in out.values() if v[0])
    print("players %d, with a photo %d" % (len(out), pics))
    if len(out) < 800:
        print("too few, keeping the old list"); return 1
    json.dump({"source": "Wikidata and Wikimedia Commons", "players": out}, open(sport + "_players.json", "w", encoding="utf-8"), ensure_ascii=False, separators=(",", ":"))
    return 0


if __name__ == "__main__":
    sys.exit(main(*sys.argv[1:2]))
