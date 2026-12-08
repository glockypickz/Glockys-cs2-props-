"""bo3.gg tournament tier_rank -> site Tier (update_games.py). Run: python tests/test_tier_games.py"""
import os, sys
sys.path.insert(0, os.path.join(os.path.dirname(__file__), ".."))
from update_games import site_tier

cases = [(1, 1), (2, 1), (3, 2), (4, 3), (5, None), (0, None), (None, None), ("3", 2), ("x", None), (True, None), (2.0, 1)]
def main():
    bad = 0
    for rank, want in cases:
        got = site_tier(rank)
        ok = got == want
        bad += not ok
        print(("  ok  " if ok else "  FAIL  ") + f"tier_rank {rank!r} -> {got!r} (want {want!r})")
    return 1 if bad else 0


if __name__ == "__main__":
    sys.exit(main())
