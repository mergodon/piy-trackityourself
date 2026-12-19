#!/usr/bin/env python3
"""Compare a new snapshot with the one before it; exit 1 when the new one looks broken, so nothing is published.

    python3 -I tools/check.py <new snapshot> [<previous snapshot>]

Stops on: more than 30% of the last run's titles gone, either kind (series, films) down by more than 40%, or a title
without a date. Prints the counts and the change: the one line of every nightly run.
"""
import json, sys

new = json.load(open(sys.argv[1]))["items"]
kinds = lambda xs: {k: sum(t["kind"] == k for t in xs) for k in ("tv", "movie")}
faults = [f"{t['id']}: no date" for t in new if not t.get("events")]
line = f"titles {len(new)} {kinds(new)}"
if len(sys.argv) > 2:
    old = json.load(open(sys.argv[2]))["items"]
    gone = {t["id"] for t in old} - {t["id"] for t in new}
    line += f", since the last: +{len({t['id'] for t in new} - {t['id'] for t in old})} -{len(gone)}"
    if old and len(gone) > 0.3 * len(old):
        faults.append(f"{len(gone)} of {len(old)} titles gone")
    for k, n in kinds(old).items():
        if n and kinds(new)[k] < 0.6 * n:
            faults.append(f"{k}: {kinds(new)[k]} titles, was {n}")
print(line)
if faults:
    print("STOP: " + "; ".join(faults[:10]), file=sys.stderr)
    sys.exit(1)
