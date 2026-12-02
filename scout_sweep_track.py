"""Daily record of Shadow S sweep skips (Overs on a likely-swept team, no pick).

Read-only: never writes lines_history or regrades. Run after results have settled:

    python scout_sweep_track.py
    python scout_sweep_track.py --file lines_history.json

Each day is the Central (America/Chicago) date of the match start. A skipped Over
"would have hit" when the actual is above the saved Scout line. These props are
not in the main Scout record. Watch this for a week after shipping shadow-scout-v3-sweep.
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
    by, tot = defaultdict(lambda: {"n": 0, "w": 0, "soft": 0}), {"n": 0, "w": 0, "soft": 0, "up": 0, "wait": 0}
    now = datetime.datetime.now(datetime.timezone.utc)
    for e in hist:
        s = e.get("shadow_s") or {}
        if not s.get("sweep_skip"):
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
        hit = act > line  # skipped Over would have hit
        d = cday(start)
        if not d:
            continue
        for row in (by[d], tot):
            row["n"] += 1
            if hit:
                row["w"] += 1
            if s.get("soft_opp"):
                row["soft"] += 1
    print("Shadow S sweep skips · Overs on a likely-swept team, no pick")
    print("Days are America/Chicago. Would-have-hit = actual > Scout line (the skipped Over).")
    print("%-12s %5s %-18s %s" % ("Day", "n", "would-have-hit", "also soft-opp"))
    for d in sorted(by):
        r = by[d]
        print("%-12s %5d %-18s %d" % (d, r["n"], rec(r["w"], r["n"]), r["soft"]))
    print("%-12s %5d %-18s %d" % ("All settled", tot["n"], rec(tot["w"], tot["n"]), tot["soft"]))
    print("Upcoming (not started): %d   waiting for a result: %d" % (tot["up"], tot["wait"]))
    if tot["n"] == 0 and tot["up"] == 0:
        print("No sweep_skip entries in %s yet (new tag grades upcoming props only)." % args.file)
    return 0


if __name__ == "__main__":
    sys.exit(main())
