#!/usr/bin/env python3
"""Our own words against the Prompt It Yourself brand, read live from promptityourself.com/api/brand.json. Exit 1 on a fault.

    python3 -I tools/brand_check.py

Reads the files that hold the site's words (site/, tools/build.py), not the source data: a film's title is its owner's.
Each rule in words.never and words.nameRules that we can check has a check here; a rule this file does not know is a
fault ("a new brand rule"), so a change of the brand is seen at the next nightly run, not months later.
Checks: no em dash or en dash; none of "guaranteed", "safe", "own your software", "pro bono"; the name written
"Prompt It Yourself" (never PIY or PromptItYourself in a visible text); never the old name; the footer line (words.footer.text);
every link to promptityourself.com carries utm_medium=referral and utm_campaign=project (words.link).
brand.json unreachable: a fault (the nightly run stops; ciu alerts).
"""
import glob, json, os, re, sys, urllib.request

ROOT = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..")
faults = []
try:
    req = urllib.request.Request("https://promptityourself.com/api/brand.json", headers={"user-agent": "trackityourself-brand-check"})
    words = json.load(urllib.request.urlopen(req, timeout=30))["words"]
except Exception as x:
    print(f"brand: brand.json not read ({x})"); sys.exit(1)

# The rules we check (their first words, as brand.json writes them) and the rules that do not apply to our words
CHECKED = ("No em dash and no en dash", 'No "guaranteed", no "safe"', "Write the name as three words", "Mate Wish Key is the old name")
NOT_OURS = ("No accented letters in names",   # a title's name is its owner's (TMDB, TVmaze)
            '"Free" only with its condition',   # about the Prompt It Yourself lessons; we do not write about them
            "Never say that someone became a developer",   # we write about films and series, not people
            "The motto is a different line", "The address is promptityourself.com", "Say the name once")
for rule in words.get("never", []) + words.get("nameRules", []):
    if not rule.startswith(CHECKED + NOT_OURS): faults.append(f"a new brand rule, not checked here: {rule!r}")

files = [f for f in glob.glob(os.path.join(ROOT, "site", "*.*")) if f.endswith((".html", ".js")) and not f.endswith("ionic.js")] + [os.path.join(ROOT, "tools", "build.py")]
for f in files:
    rel = os.path.relpath(f, ROOT)
    for n, line in enumerate(open(f), 1):
        if re.search("[\u2013\u2014]", line): faults.append(f"{rel}:{n}: an em or en dash")
        for w in ("guaranteed", "safe", "own your software", "pro bono"):
            if re.search(rf"\b{w}\b", line, re.I): faults.append(f"{rel}:{n}: \"{w}\"")
        if re.search(r">[^<]*\b(PIY|PromptItYourself)\b[^<]*<", line): faults.append(f"{rel}:{n}: the name written short")
        if re.search(r"Mate Wish Key", line): faults.append(f"{rel}:{n}: the old name")
        for u in re.findall(r"https://promptityourself\.com/\?[^\"'\s]*", line):
            if "utm_medium=referral" not in u or "utm_campaign=project" not in u: faults.append(f"{rel}:{n}: a link without the UTM tags: {u}")
if words["footer"]["text"] not in open(os.path.join(ROOT, "tools", "build.py")).read():
    faults.append(f"tools/build.py: the footer line {words['footer']['text']!r} is missing")
print(f"brand: {len(files)} files, {len(faults)} faults (rules from brand.json)")
for x in faults: print(" ", x)
sys.exit(1 if faults else 0)
