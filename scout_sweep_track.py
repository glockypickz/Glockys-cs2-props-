"""Daily record of Shadow S likely-swept Unders and map-and-sweep exception Overs.

Read-only: never writes lines_history or regrades. Run after results have settled:

    python scout_sweep_track.py
    python scout_sweep_track.py --file lines_history.json

Each day is the Central (America/Chicago) date of the match start. Flipped
Unders hit when actual < Scout line. Exception Overs hit when actual > line.
Old no-pick (sweep_skip) entries are counted with the Unders, using whether
the skipped Over would have missed (actual < line). Watch this for a week
after shipping shadow-scout-v3-under.
"""
import argparse, datetime, json, sys
from collections import defaultdict
from zoneinfo import ZoneInfo

CT = ZoneInfo("America/Chicago")


def cday(start):
    try:
        t = datetime.datetime.fromisoformat(str(start).replace("Z", "+00:00"))
        return t.astimezone(CT).date().isoformat()
    except Exception:
        return None


def rec(w, n):
    if not n:
        return "–"
    return "%d-%d (%.1f%%)" % (w, n - w, 100.0 * w / n)


def main(argv=None):
    ap = argparse.ArgumentParser(description=__doc__)
    ap.add_argument("--file", default="lines_history.json")
    args = ap.parse_args(argv)
    try:
        hist = json.load(open(args.file, encoding="utf-8"))
    except FileNotFoundError:
        print("no file:", args.file, file=sys.stderr)
        return 1
    if isinstance(hist, dict):
        hist = hist.get("lines") or hist.get("history") or hist.get("entries") or []
    def blank():
        return {"un": 0, "uw": 0, "en": 0, "ew": 0}
    by, tot = defaultdict(blank), blank()
    tot.update(up=0, wait=0)
    now = datetime.datetime.now(datetime.timezone.utc)
    for e in hist:
        s = e.get("shadow_s") or {}
        kind = "ex" if s.get("sweep_ex") else ("under" if (s.get("sweep_under") or s.get("sweep_skip")) else None)
        if not kind:
            continue
        start = e.get("start")
        try:
            t = datetime.datetime.fromisoformat(str(start).replace("Z", "+00:00"))
        except Exception:
            continue
        if t > now:
            tot["up"] += 1
            continue
        rs = e.get("result") or {}
        if rs.get("outcome") == "void" or rs.get("act") is None:
            tot["wait"] += 1
            continue
        try:
            act, line = float(rs["act"]), float(s.get("line", e.get("line")))
        except (TypeError, ValueError):
            tot["wait"] += 1
            continue
        if act == line:
            continue
        d = cday(start)
        if not d:
            continue
        hit = (act > line) if kind == "ex" else (act < line)
        for row in (by[d], tot):
            if kind == "ex":
                row["en"] += 1
                if hit:
                    row["ew"] += 1
            else:
                row["un"] += 1
                if hit:
                    row["uw"] += 1
    print("Shadow S likely-swept Unders and exception Overs")
    print("Days are America/Chicago. Under hit = actual < Scout line. Exception Over hit = actual > line.")
    print("%-12s %6s %-18s %6s %-18s" % ("Day", "n Under", "Under hit", "n Ex-O", "Over hit"))
    for d in sorted(by):
        r = by[d]
        print("%-12s %6d %-18s %6d %-18s" % (d, r["un"], rec(r["uw"], r["un"]), r["en"], rec(r["ew"], r["en"])))
    print("%-12s %6d %-18s %6d %-18s" % ("All settled", tot["un"], rec(tot["uw"], tot["un"]), tot["en"], rec(tot["ew"], tot["en"])))
    print("Upcoming (not started): %d   waiting for a result: %d" % (tot["up"], tot["wait"]))
    if tot["un"] == 0 and tot["en"] == 0 and tot["up"] == 0:
        print("No sweep_under / sweep_ex entries in %s yet (new tag grades upcoming props only)." % args.file)
    return 0


if __name__ == "__main__":
    sys.exit(main())
