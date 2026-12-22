"""Tennis player photos for the admin Tennis tab: Wikidata (who) + Wikimedia Commons (openly licensed picture, author, licence).
Writes tennis_photos.json: {"players": {"<name words sorted>": [thumb url, birth year, author, licence, file page]}}. Nothing to do with CS2.
Two different players with the same name are left out, so nobody gets someone else's face. Licences ask for credit: the tab shows it."""
import html, json, re, sys, time, unicodedata, urllib.parse, urllib.request

UA = {"User-Agent": "tennis-photo-index/1.0", "Accept": "application/json"}
SPARQL = """SELECT ?p ?en ?mul ?img ?dob WHERE { ?p wdt:P106 wd:Q10833314; wdt:P18 ?img; wdt:P569 ?dob. FILTER(YEAR(?dob) >= 1984)
 OPTIONAL { ?p rdfs:label ?en. FILTER(LANG(?en) = "en") } OPTIONAL { ?p rdfs:label ?mul. FILTER(LANG(?mul) = "mul") } }"""


def post(url, data):
    for i in range(4):
        try:
            with urllib.request.urlopen(urllib.request.Request(url, urllib.parse.urlencode(data).encode(), UA), timeout=90) as r:
                return json.load(r)
        except Exception as e:
            if i == 3:
                raise
            print("retry:", str(e)[:100]); time.sleep(10 * (i + 1))


def key(name):
    s = unicodedata.normalize("NFKD", name or "").encode("ascii", "ignore").decode().lower()
    return " ".join(sorted(re.findall(r"[a-z0-9]+", s)))


def clean(s):
    return " ".join(html.unescape(re.sub(r"<[^>]+>", " ", s or "")).split())[:80]


def people(rows):
    """name key -> (birth year, file name); names shared by two different people are dropped."""
    seen, out = {}, {}
    for r in rows:
        g = lambda k: (r.get(k) or {}).get("value", "")
        k, pid = key(g("en") or g("mul")), g("p")
        if not k or not g("dob")[:4].isdigit():
            continue
        seen.setdefault(k, set()).add(pid)
        out.setdefault(k, (int(g("dob")[:4]), urllib.parse.unquote(g("img").rsplit("/", 1)[-1]).replace("_", " ")))
    return {k: v for k, v in out.items() if len(seen[k]) == 1}


def main():
    ppl = people(post("https://query.wikidata.org/sparql", {"query": SPARQL, "format": "json"})["results"]["bindings"])
    files = sorted({f for _, f in ppl.values()}); info = {}
    for i in range(0, len(files), 50):
        q = post("https://commons.wikimedia.org/w/api.php", {"action": "query", "format": "json", "formatversion": 2, "prop": "imageinfo", "iiprop": "url|extmetadata",
                 "iiurlwidth": 250, "iiextmetadatafilter": "Artist|LicenseShortName", "titles": "|".join("File:" + f for f in files[i:i + 50])})
        for p in q.get("query", {}).get("pages", []):
            ii = (p.get("imageinfo") or [{}])[0]; m = ii.get("extmetadata") or {}
            lic = clean((m.get("LicenseShortName") or {}).get("value"))
            if ii.get("thumburl") and lic:
                info[p["title"][5:]] = [ii["thumburl"], clean((m.get("Artist") or {}).get("value")), lic, ii.get("descriptionurl", "")]
        time.sleep(0.5)
    out = {k: [info[f][0], y] + info[f][1:] for k, (y, f) in sorted(ppl.items()) if f in info}
    print("players with a photo: %d (of %d found)" % (len(out), len(ppl)))
    if len(out) < 500:
        print("too few, keeping the old list"); return 1
    json.dump({"source": "Wikimedia Commons", "players": out}, open("tennis_photos.json", "w", encoding="utf-8"), ensure_ascii=False, separators=(",", ":"))
    return 0


if __name__ == "__main__":
    sys.exit(main())
