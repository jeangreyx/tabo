#!/usr/bin/env bash
# Tests, updates the box, then publishes the site. Rooms being played survive the restart.
set -euo pipefail
cd "$(dirname "$0")"
BOX=${BOX:-oracle-vps}
npm test
rsync -a package.json package-lock.json server.js public box "$BOX:tabo/"
ssh "$BOX" 'set -e; cd ~/tabo; npm ci --omit=dev --silent
  mkdir -p bin; [ -x bin/cloudflared ] || { curl -fsSL -o bin/cloudflared https://github.com/cloudflare/cloudflared/releases/latest/download/cloudflared-linux-arm64; chmod +x bin/cloudflared; }
  sudo cp box/*.service /etc/systemd/system/; sudo systemctl daemon-reload
  sudo systemctl enable --quiet tabo tabo-tunnel; sudo systemctl restart tabo; sudo systemctl start tabo-tunnel'
# The free tunnel gets a new address whenever it restarts, so always publish the current one.
URL=""
for _ in $(seq 20); do
  URL=$(ssh "$BOX" 'sudo journalctl -u tabo-tunnel _SYSTEMD_INVOCATION_ID=$(systemctl show -p InvocationID --value tabo-tunnel) -o cat | grep -oE "https://[a-z0-9-]+\.trycloudflare\.com" | tail -1' || true)
  [ -n "$URL" ] && break; sleep 1
done
[ -n "$URL" ] || { echo "No tunnel address found"; exit 1; }
sed -i.bak "s|^export const SERVER = .*|export const SERVER = '$URL';|" public/config.js && rm public/config.js.bak
HASH=$(cat $(ls public/*.* public/*/* | grep -v 'sw.js') | shasum | cut -c1-10)
sed -i.bak "s|^const CACHE = .*|const CACHE = 'tabo-$HASH';|" public/sw.js && rm public/sw.js.bak
git add -A; git diff --cached --quiet || git commit -qm "${1:-Update Tabo}" -m "Co-Authored-By: Claude Opus 5.6 <noreply@anthropic.com>"
git push -q origin main
echo "Rooms: $URL"
