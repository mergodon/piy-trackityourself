"""Google Search Console, read only (webmasters.readonly): prints the JSON of one call.

    sops -d --extract '["MWK_GSC_KEY"]' ~/projects/td-sops/apps/mwk-social.enc.env | python3 -I tools/gsc.py <call>
    calls: sites | sitemaps <site> | query <site> '<body json>' | inspect <site> <url>      (<site>: sc-domain:trackityourself.com)

The key: piy-social's service account gsc-reader@mwk-social-stats (owner of sc-domain:trackityourself.com), base64 JSON on
stdin, never on disk. Signed with RS256 because Google's token endpoint takes only that.
The sitemaps call's "indexed" is always 0 (Google no longer fills it): inspect pages to count what is indexed."""
import base64, json, sys, time, urllib.parse, urllib.request
from cryptography.hazmat.primitives import hashes, serialization
from cryptography.hazmat.primitives.asymmetric import padding

_s = sys.stdin.read().strip()
k = json.loads(_s if _s.startswith("{") else base64.b64decode(_s))
b64 = lambda b: base64.urlsafe_b64encode(b).rstrip(b"=")
now = int(time.time())
head = b64(json.dumps({"alg": "RS256", "typ": "JWT"}).encode())
claim = b64(json.dumps({"iss": k["client_email"], "scope": "https://www.googleapis.com/auth/webmasters.readonly",
                        "aud": k["token_uri"], "iat": now, "exp": now + 3600}).encode())
key = serialization.load_pem_private_key(k["private_key"].encode(), None)
sig = b64(key.sign(head + b"." + claim, padding.PKCS1v15(), hashes.SHA256()))
tok = json.load(urllib.request.urlopen(k["token_uri"], urllib.parse.urlencode(
    {"grant_type": "urn:ietf:params:oauth:grant-type:jwt-bearer", "assertion": (head + b"." + claim + b"." + sig).decode()}).encode()))["access_token"]


def call(url, body=None):
    r = urllib.request.Request(url, json.dumps(body).encode() if body else None,
                               {"Authorization": f"Bearer {tok}", "content-type": "application/json"})
    try: return json.load(urllib.request.urlopen(r))
    except urllib.error.HTTPError as e: return {"http": e.code, "error": e.read().decode()[:400]}


W = "https://www.googleapis.com/webmasters/v3"
cmd, args = sys.argv[1], sys.argv[2:]
q = lambda s: urllib.parse.quote(s, safe="")
if cmd == "sites": out = call(f"{W}/sites")
elif cmd == "sitemaps": out = call(f"{W}/sites/{q(args[0])}/sitemaps")
elif cmd == "query": out = call(f"{W}/sites/{q(args[0])}/searchAnalytics/query", json.loads(args[1]))
elif cmd == "inspect": out = call("https://searchconsole.googleapis.com/v1/urlInspection/index:inspect", {"inspectionUrl": args[1], "siteUrl": args[0]})
print(json.dumps(out, indent=1))
