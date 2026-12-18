"""Line-range trends for the grade screen (display only): how settled single-player Maps 1-2 props in each line range
finished against the line over the last 21 and 7 days. Writes line_bands.json; nothing else is read or changed.
A walk-forward test (Dec 8-17 2026, 2,395 picks) found that leaning the grade on these trends automatically lost
(52.9% vs 54.0% without): ranges flip from week to week. So customers see the trend, and the grade is not moved by it.
Ranges that held for weeks are handled in grader.py (HIGH_LINE_* and HS_HIGH_*)."""
import datetime, json

CT = datetime.timezone(datetime.timedelta(hours=-6))
BANDS = {"kills": [0, 26, 28, 30, 32, 99], "hs": [0, 12, 14, 16, 99]}


def main():
    hist = json.load(open("lines_history.json", encoding="utf-8"))
    hist = hist["entries"] if isinstance(hist, dict) else hist
    today = datetime.datetime.now(CT).date()
    acc = {}
    for e in hist:
        r, lk = e.get("result"), e.get("lock") or {}
        if not isinstance(r, dict) or r.get("act") is None or r.get("outcome") == "void" or "+" in str(e.get("player", "")):
            continue
        if str(e.get("period") or "Maps 1-2").replace(" ", "").lower() == "map1":
            continue
        st = "kills" if e.get("stat") == "Kills" else "hs" if e.get("stat") == "Headshots" else None
        try:
            line, act = float(lk.get("line", e.get("line"))), float(r["act"])
            d = datetime.datetime.fromisoformat(str(e["start"]).replace("Z", "+00:00")).astimezone(CT).date()
        except (TypeError, ValueError, KeyError):
            continue
        if st is None or act == line or (today - d).days > 21:
            continue
        ed = BANDS[st]
        for i in range(len(ed) - 1):
            if ed[i] <= line < ed[i + 1]:
                for span in (21, 7):
                    if (today - d).days <= span:
                        a = acc.setdefault((st, i, span), [0, 0])
                        a[0] += act < line; a[1] += 1
    out = {"updated": datetime.datetime.now(CT).isoformat(timespec="minutes"), "bands": {}}
    for st, ed in BANDS.items():
        out["bands"][st] = [{"lo": ed[i], "hi": ed[i + 1],
                             "u21": acc.get((st, i, 21), [0, 0])[0], "n21": acc.get((st, i, 21), [0, 0])[1],
                             "u7": acc.get((st, i, 7), [0, 0])[0], "n7": acc.get((st, i, 7), [0, 0])[1]} for i in range(len(ed) - 1)]
    json.dump(out, open("line_bands.json", "w", encoding="utf-8"), separators=(",", ":"))
    print("line_bands.json:", json.dumps(out["bands"])[:400])


if __name__ == "__main__":
    main()
