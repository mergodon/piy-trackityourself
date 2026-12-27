"""tools/google_pages.py, the rule: python3 -I tests/test_google_pages.py"""
import importlib.util, os
s = importlib.util.spec_from_file_location("g", os.path.join(os.path.dirname(os.path.abspath(__file__)), "../tools/google_pages.py"))
g = importlib.util.module_from_spec(s); s.loader.exec_module(g)

pg = lambda path, score=None, ok=True, coming=True: {"path": path, "ok": ok, "coming": coming, "score": score}
DAY = "2027-02-01"
pages = [pg("/")] + [pg(f"/tv/s{i}") for i in range(40)] + [pg("/tv/thin", ok=False), pg("/tv/hot", 90), pg("/tv/over", 95, coming=False), pg("/tv/cool", 59)]
rows = [("2026-12-21", f"/tv/s{i}", 100 - i) for i in range(40)] + [("2026-12-21", "/tv/thin", 999), ("2026-12-21", "/", 999)]

first = g.pick(pages, rows, None, "2026-12-27")
assert list(first["in"]) == [f"/tv/s{i}" for i in range(30)], "the first run: the 30 most shown, never a thin page or Home"
one = g.pick(pages, rows, first, "2026-12-28")
assert [p for p in one["in"] if p not in first["in"]] == ["/tv/s30", "/tv/s31", "/tv/s32"], "3 a day, the most shown first"
assert g.pick(pages, rows, one, "2026-12-28") == one, "a second run on the same day adds none"
s = one
for d in range(29, 32): s = g.pick(pages, rows, s, f"2026-12-{d}")
assert len(s["in"]) == 41 and s["in"]["/tv/hot"]["why"] == "trend 90", "then the trend"
assert not {"/tv/over", "/tv/cool", "/tv/thin"} & set(s["in"]), "no reason, no page"

old = {"in": {p: {"since": "2026-12-27", "why": "x"} for p in ("/tv/s1", "/tv/s2")} | {"/tv/s3": {"since": "2027-01-20", "why": "x"}}, "out": {}}
late = [("2027-01-20", "/tv/s1", 5), ("2027-01-20", "/", 200)]
r = g.pick(pages, late, old, DAY)
assert r["out"] == {"/tv/s2": DAY} and {"/tv/s1", "/tv/s3"} <= set(r["in"]), "never shown in its 28 days: out; a new page has time"
assert "/tv/s2" not in g.pick(pages, rows, r, "2027-02-02")["in"], "it does not come back at once"
assert "/tv/s2" in g.pick(pages, late, old, "2027-01-26")["in"], "not before its 28 days"
assert "/tv/s2" in g.pick(pages, late[:1], old, DAY)["in"], "the whole site not shown: no page is judged"

mon = {"in": {"/releases/december-2026": {"since": "2026-12-27", "why": "search 140"}, "/tv/gone": {"since": "2026-12-27", "why": "x"}}, "out": {}}
m = g.pick([pg("/releases/january-2027")], [], mon, "2027-01-01")
assert list(m["in"]) == ["/releases/january-2027"], "a month that is over gives its place to the next; a page not built leaves"
print("google_pages: all rules pass")
