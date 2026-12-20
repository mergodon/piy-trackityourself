#!/usr/bin/env python3
"""Make a picture for the site in one of our styles (mate, 2026-12-20: "lets start using replicate", 3 directions).

    python3 -I tools/art.py --style dot|night|clay --scene "<what the picture shows>" --aspect 9:16|16:9|1:1 --out <file>.jpg

The pattern of mergodon/piy-coach-it-yourself tools/news_art.py: one model makes the picture, a second one checks it.
- The scene names only general things (a calendar, popcorn, a TV, a ticket). Never a film, series, character, poster,
  studio or logo: their owners' art is not ours to change or use (README "Sources").
- Model: black-forest-labs/flux-1.1-pro on Replicate. Check: CHECK_MODEL fails a picture with any writing (models draw
  fake words) or a character or logo it recognises. A failed picture is made again, at most TRIES times, then exit 1.
- Key: REPLICATE_API_TOKEN (machine env, ~/.secrets).
"""
import argparse, base64, json, os, sys, time, urllib.error, urllib.request

BRAND = ("Colours: almost black background (#0b0b0c), clean white, and one vivid orange accent (#ff4d00) used sparingly, "
         "like a single dot of light. ")
NO_TEXT = ("Screens, tickets and pages show only simple shapes and blank bars, never writing. "
           "Absolutely no text, no letters, no numbers, no words, no logos, no film or TV characters, no real posters.")
STYLES = {
    # A: our brand as a picture: flat shapes, lots of black, the orange dot
    "dot": "Minimal flat graphic illustration, bold geometric shapes, crisp edges, generous empty black space, Swiss poster feel, {scene}. ",
    # B: the feeling of a night in: photo, dark room, one warm orange light
    "night": "Cinematic photograph, dark moody room at night, shallow depth of field, soft film grain, lit only by a warm orange glow, {scene}. ",
    # D: a film still of no real film: anamorphic, graded, one warm orange light (mate: "cinematic real movies")
    "cinema": "Cinematic film still, anamorphic widescreen, 35mm film look, dramatic teal and orange colour grade, volumetric light, "
              "photorealistic, original characters only, faces small or turned away, {scene}. ",
    # C: the PIY family's clay look, in our colours
    "clay": "Cute 3D clay render, soft studio light, rounded toy-like objects, matte surfaces, {scene}. ",
}
CHECK = ("You check a picture for a website. Answer only JSON: {\"text\": true|false, \"character\": \"<name>\" or null, \"why\": \"...\"}. "
         "text = the picture shows any letters, words, numbers or writing (even small, blurred or fake). "
         "character = the name of a specific character, mascot, film poster or logo from a real film, series, studio or brand "
         "that you recognise in the picture. Popcorn, tickets, TVs, calendars, sofas and shapes are not characters: then null.")
MODEL, CHECK_MODEL, TRIES = "black-forest-labs/flux-1.1-pro", "openai/gpt-4.1-mini", 3


def call(model, inp):
    h = {"Authorization": f"Bearer {os.environ['REPLICATE_API_TOKEN']}", "Content-Type": "application/json",
         "Prefer": "wait=60", "User-Agent": "piy-trackityourself-art/1"}
    req = urllib.request.Request(f"https://api.replicate.com/v1/models/{model}/predictions", json.dumps({"input": inp}).encode(), h)
    try:
        p = json.load(urllib.request.urlopen(req, timeout=120))
    except urllib.error.HTTPError as e:
        raise RuntimeError(f"{model}: HTTP {e.code} {e.read()[:200].decode(errors='replace')}") from None
    while p["status"] not in ("succeeded", "failed", "canceled"):
        time.sleep(2)
        p = json.load(urllib.request.urlopen(urllib.request.Request(p["urls"]["get"], headers=h), timeout=60))
    if p["status"] != "succeeded":
        raise RuntimeError(f"{model}: {p['status']} {p.get('error')}")
    return p["output"]


def check(jpg):
    out = call(CHECK_MODEL, {"prompt": CHECK, "image_input": ["data:image/jpeg;base64," + base64.b64encode(jpg).decode()]})
    out = "".join(out) if isinstance(out, list) else str(out)
    d = json.loads(out[out.index("{"):out.rindex("}") + 1])
    return d.get("text") is False and d.get("character") in (None, "null", ""), d


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--style", choices=STYLES, required=True)
    ap.add_argument("--scene", required=True)
    ap.add_argument("--aspect", default="16:9", choices=["16:9", "9:16", "1:1", "3:2", "2:3"])
    ap.add_argument("--out", required=True)
    a = ap.parse_args()
    prompt = STYLES[a.style].format(scene=a.scene) + BRAND + NO_TEXT
    for n in range(1, TRIES + 1):
        url = call(MODEL, {"prompt": prompt, "aspect_ratio": a.aspect, "output_format": "jpg", "output_quality": 90, "safety_tolerance": 2})
        url = url[0] if isinstance(url, list) else url
        jpg = urllib.request.urlopen(url, timeout=120).read()
        try:
            ok, why = check(jpg)
        except Exception as e:   # the checker is gone or refuses: stop at one paid picture
            sys.exit(f"check model failed: {e}")
        if ok:
            open(a.out, "wb").write(jpg)
            print(f"{a.out}: ok on try {n}")
            return
        print(f"{a.out}: try {n} failed the check: {why}", file=sys.stderr)
    sys.exit(f"{a.out}: no clean picture in {TRIES} tries")


if __name__ == "__main__":
    main()
