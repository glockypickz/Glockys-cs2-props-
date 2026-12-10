"""Shadow grader (admin only): Scout, saved on each line's history entry as e["shadow_s"].

It never changes the live grade, the live lock or anything customers see. The live grader (grader.py) is untouched.

Scout (scout_model.py, coefficients in scout_params.json): kills per round (recency-weighted + season + head-to-head)
x expected rounds x maps, then the opponent adjustment (deaths per player-round the opponent gives up vs the opponents
he faced). Headshots = that x his headshots per kill. Same letters as live (v1 cutoffs + Under break-even rule).
Saved once, before the match starts, with a "what moved it" list and the likely maps (veto estimate, context only).
Never overwritten after that.

Shadow A (e["shadow"], last-10 recipe) and Shadow B (e["shadow_b"]) were retired on 2026-12-10. Entries saved before
then still carry those fields; nothing reads them any more.
"""
_SCOUT = {}


def _scout(gr):
    k = id(gr)
    if k not in _SCOUT:
        import scout_model
        _SCOUT.clear()
        _SCOUT[k] = scout_model.ScoutGrader(gr)
    return _SCOUT[k]


def apply(gr, e, now, t0):
    """Add e["shadow_s"] (Scout) to one history entry: only before the match starts, once, never overwritten."""
    if t0 and now and now >= t0:
        return
    if e.get("shadow_s") or gr is None:
        return
    try:
        s = _scout(gr).grade_entry(e)
        s["at"] = now.isoformat(timespec="seconds") if now else None
        e["shadow_s"] = s
    except Exception as ex:
        print("shadow S failed for", e.get("player"), ex)
