#!/usr/bin/env python3
"""Our own words against the Prompt It Yourself brand (promptityourself.com/api/brand.json, words.never). Exit 1 on a fault.

    python3 -I tools/brand_check.py

Reads the files that hold the site's words (site/, tools/build.py), not the source data: a film's title is its owner's.
Checks: no em dash or en dash; none of "guaranteed", "safe", "own your software", "pro bono"; the name written
"Prompt It Yourself" (never PIY or PromptItYourself in a visible text); the footer line "Made by Prompt It Yourself".
"""
import glob, os, re, sys

ROOT = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..")
files = [f for f in glob.glob(os.path.join(ROOT, "site", "*.*")) if f.endswith((".html", ".js"))] + [os.path.join(ROOT, "tools", "build.py")]
faults = []
for f in files:
    for n, line in enumerate(open(f), 1):
        rel = os.path.relpath(f, ROOT)
        if re.search("[\u2013\u2014]", line): faults.append(f"{rel}:{n}: an em or en dash")
        for w in ("guaranteed", "safe", "own your software", "pro bono"):
            if re.search(rf"\b{w}\b", line, re.I): faults.append(f"{rel}:{n}: \"{w}\"")
        if re.search(r">[^<]*\b(PIY|PromptItYourself)\b[^<]*<", line): faults.append(f"{rel}:{n}: the name written short")
if "Made by Prompt It Yourself" not in open(os.path.join(ROOT, "tools", "build.py")).read():
    faults.append("tools/build.py: the footer line \"Made by Prompt It Yourself\" is missing")
print(f"brand: {len(files)} files, {len(faults)} faults")
for x in faults: print(" ", x)
sys.exit(1 if faults else 0)
