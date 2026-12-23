#!/bin/bash
# Our public address -> the Worker secret OWN_IP, only when it changed (worker/index.js: our own visits are not counted).
# The last one is kept in var/own-ip (gitignored); it is never printed. Needs the deploy token in the env, README "Deploy".
set -euo pipefail
cd "$(dirname "$0")/.."
ip=$(curl -4 -fsS -m 10 https://www.cloudflare.com/cdn-cgi/trace | sed -n 's/^ip=//p')
[[ "$ip" =~ ^[0-9]+(\.[0-9]+){3}$ ]] || { echo "own address: no answer" >&2; exit 1; }
[ "$ip" = "$(cat var/own-ip 2>/dev/null || true)" ] && { echo "own address: the same"; exit 0; }
printf %s "$ip" | WRANGLER_HIDE_BANNER=true npx wrangler secret put OWN_IP >/dev/null
printf %s "$ip" > var/own-ip
echo "own address: updated"
