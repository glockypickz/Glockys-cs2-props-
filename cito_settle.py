"""Settle backup from Cito, run by the results job (every few hours) instead of once a day.

For locked picks whose match started CITO_SETTLE_AGE_H+ hours ago (default 2) and that bo3.gg has not settled (usually a
player bo3.gg does not track, or a match it never logged), reads that match's per-map player stats from Cito and saves
them to cito_cache/_results_index.json. settle.py (run by the lines job) reads that file; it never calls Cito itself.
Budget: at most CITO_SETTLE_RUN_MAX calls per run (default 4, about two matches), inside cito_client's daily cap.
Never fails the job."""
import datetime, os
import cito_client
from cito_client import Cito
import cito_update as U

AGE_H = float(os.environ.get("CITO_SETTLE_AGE_H", "2"))
MAX_AGE_H = float(os.environ.get("CITO_SETTLE_MAX_AGE_H", "72"))   # settle.py voids unsettled picks after 72h
RUN_MAX = int(os.environ.get("CITO_SETTLE_RUN_MAX", "4"))


def main():
    cito_client.load_dotenv()
    c = Cito()
    if c.offline:
        print("cito settle: no CITO_API_KEY, skipped")
        return
    now = datetime.datetime.now(datetime.timezone.utc)
    todo = U.settle_candidates(now, AGE_H, MAX_AGE_H)
    print("cito settle: %d matches with open picks bo3.gg has not settled, %d calls left today" % (len(todo), c.calls_left_today()))
    if not todo:
        return
    U.settle_backup(c, now, U.results_index(c), min_age_h=AGE_H, max_calls=RUN_MAX, max_age_h=MAX_AGE_H)
    idx = U.results_index(c)
    if idx["matches"]:
        U._dump(os.path.join(c.cache_dir, "_results_index.json"), idx)
    print("cito settle: %d Cito calls, index has %d matches" % (c.calls, len(idx["matches"])))


if __name__ == "__main__":
    try:
        main()
    except Exception as e:
        print("cito settle skipped:", type(e).__name__, e)
