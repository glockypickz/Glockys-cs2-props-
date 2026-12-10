"""Player roles (AWPer, Rifler, IGL...) -> roles.json, used with permission from CS Daily Game (csdailygame.com).

Display only: the grade screen shows the role next to the player, with a credit link. Never an input to the grader.

How it stays light on their site:
  * one request for their player sitemap, then only the player pages of people on our boards
    (lines.json, lines_history.json, pregame.json), current board first;
  * each player is re-checked at most every REFRESH_DAYS, players they don't list are retried after MISS_DAYS;
  * at most ROLES_MAX pages per run, one at a time, ROLES_DELAY seconds apart, stop on repeated errors.
The site checks the saved team against the prop's team, so a same-name player on another team never shows a role.
Never fails the job: on any error the old file is kept.
"""
import datetime, html, json, os, re, time, urllib.error, urllib.request

SITE = "https://csdailygame.com"
UA = "Mozilla/5.0 (compatible; GlockysPropGrader/1.0; roles used with permission)"
MAX = int(os.environ.get("ROLES_MAX", "250"))
DELAY = float(os.environ.get("ROLES_DELAY", "2"))
REFRESH_DAYS, MISS_DAYS = 30, 14
OUT = "roles.json"


def load(path, default):
    try:
        with open(path, encoding="utf-8") as f:
            return json.load(f)
    except Exception:
        return default


def norm(s):
    return re.sub(r"[^a-z0-9]", "", str(s or "").lower())


def get(url):
    req = urllib.request.Request(url, headers={"User-Agent": UA, "Accept": "text/html,application/xml"})
    with urllib.request.urlopen(req, timeout=30) as r:
        return r.read().decode("utf-8", "replace")


def field(page, label):
    m = re.search(r"<b>" + label + r":</b>\s*(.*?)</li>", page, re.S)
    if not m:
        return ""
    return re.sub(r"\s+", " ", html.unescape(re.sub(r"<[^>]+>", " ", m.group(1)))).strip()


def board_players():
    """Players on our boards, most relevant first: today's lines, then history/pregame by most recent."""
    seen, order = set(), []

    def add(name):
        for n in str(name or "").split(" + "):
            n = n.strip()
            if n and n not in seen:
                seen.add(n)
                order.append(n)

    lines = load("lines.json", {})
    for l in (lines.get("lines") if isinstance(lines, dict) else lines) or []:
        add(l.get("player"))
    rest = []
    for f in ("lines_history.json", "pregame.json"):
        for e in (load(f, {}) or {}).get("entries", []) or []:
            rest.append((str(e.get("starts_at") or e.get("date") or ""), e.get("player")))
    for _, p in sorted(rest, key=lambda x: x[0], reverse=True):
        add(p)
    return order


def main():
    old = load(OUT, {})
    roles = old.get("roles", {}) if isinstance(old, dict) else {}
    miss = old.get("miss", {}) if isinstance(old, dict) else {}
    today = datetime.date.today()

    def age(d):
        try:
            return (today - datetime.date.fromisoformat(d)).days
        except Exception:
            return 10 ** 6

    try:
        sm = get(SITE + "/sitemap-players.xml")
    except Exception as e:
        print("sitemap failed, keeping old file:", e)
        return
    slugs = {}
    for u in re.findall(r"<loc>\s*([^<\s]+)\s*</loc>", sm):
        m = re.fullmatch(re.escape(SITE) + r"/players/([^/?#]+)", u)
        if m:
            slugs.setdefault(norm(m.group(1)), m.group(1))
    print(len(slugs), "player pages listed")

    todo = []
    for name in board_players():
        k = norm(name)
        if not k:
            continue
        if k not in slugs:
            continue
        r = roles.get(name)
        if r and age(r.get("checked")) < REFRESH_DAYS:
            continue
        if name in miss and age(miss[name]) < MISS_DAYS:
            continue
        todo.append(name)
    print(len(todo), "to check, doing up to", MAX)

    done = errs = 0
    for name in todo[:MAX]:
        slug = slugs[norm(name)]
        try:
            page = get(SITE + "/players/" + slug)
        except urllib.error.HTTPError as e:
            if e.code == 404:
                miss[name] = today.isoformat()
                continue
            errs += 1
            print("HTTP", e.code, "on", slug)
            if e.code == 429 or errs >= 5:
                print("stopping early")
                break
            time.sleep(DELAY * 5)
            continue
        except Exception as e:
            errs += 1
            print("error on", slug, e)
            if errs >= 5:
                break
            continue
        finally:
            time.sleep(DELAY)
        role = field(page, "Role")
        if role:
            roles[name] = {"r": role, "t": field(page, "Current team"), "s": slug, "checked": today.isoformat()}
            miss.pop(name, None)
        else:
            miss[name] = today.isoformat()
        done += 1

    out = {"updated": datetime.datetime.now(datetime.timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ"),
           "source": "CS Daily Game", "source_url": SITE, "note": "Used with permission. Display only.",
           "roles": dict(sorted(roles.items(), key=lambda kv: kv[0].lower())),
           "miss": dict(sorted(miss.items()))}
    with open(OUT, "w", encoding="utf-8") as f:
        json.dump(out, f, ensure_ascii=False, separators=(",", ":"))
    print("checked", done, "pages,", len(roles), "roles saved,", errs, "errors")


if __name__ == "__main__":
    try:
        main()
    except Exception as e:
        print("roles update failed, keeping old file:", e)
