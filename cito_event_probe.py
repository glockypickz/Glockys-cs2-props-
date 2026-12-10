"""One-off, read-only: layout of Cito event standings rows (2 calls)."""
import json, cito_api
def short(x, n=1500):
    s = json.dumps(x, ensure_ascii=False, default=str); return s if len(s) <= n else s[:n] + "..."
for ev in ("cs2-event-9498",):
    b = cito_api.get("/cs2/events/%s/standings" % ev, tries=1)
    st = (b.get("data") or {}).get("standings")
    print("standings type:", type(st).__name__, "len", len(st) if hasattr(st, "__len__") else "")
    if isinstance(st, list):
        for r in st[:3]: print("ROW:", short(r, 900))
    elif isinstance(st, dict):
        print("keys:", list(st.keys())[:20]); print(short(st, 2500))
    print("heavy:", short({k: (b.get("data") or {}).get(k) for k in ("heavyFieldsOmitted", "heavyFieldsAvailableAt", "dataAvailable")}, 600))
print("calls:", cito_api.STATS)
