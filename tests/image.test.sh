#!/usr/bin/env bash
# The real image: build it, start it with nothing configured, and check what a fresh install sees
# (health before setup, every page sent to /setup, the extension downloads), and how it runs
# (as `node`, with /data a volume and a health check). Needs Docker.
set -euo pipefail
cd "$(dirname "$0")/.."

name="stellar-test-$$"
port="${STELLAR_TEST_PORT:-13100}"
docker build -q -t "$name" . >/dev/null
docker run -d --rm --name "$name" -p "127.0.0.1:$port:3000" "$name" >/dev/null
fail=0
trap '[ "$fail" = 0 ] || docker logs "$name" 2>&1 | tail -40; docker rm -f "$name" >/dev/null 2>&1 || true; docker rmi -f "$name" >/dev/null 2>&1 || true' EXIT

base="http://127.0.0.1:$port"
for _ in $(seq 1 120); do curl -fs "$base/api/health" >/dev/null && break; sleep 0.5; done

check() { # description, expected, actual
  if [ "$2" = "$3" ]; then echo "ok   $1"; else echo "FAIL $1: expected '$2', got '$3'"; fail=1; fi
}
status() { curl -s -o /dev/null -w '%{http_code}' "$base$1"; }
header() { curl -s -D - -o /dev/null "$base$1" | tr -d '\r' | awk -v h="$2" 'tolower($1) == tolower(h)":" { $1 = ""; sub(/^ /, ""); print }'; }
json() { curl -s "$base/api/health" | node -e 'let s="";process.stdin.on("data",d=>s+=d).on("end",()=>console.log(JSON.parse(s)[process.argv[1]]))' "$1"; }

check "health answers before setup" "200" "$(status /api/health)"
check "health status" "ok" "$(json status)"
check "an unconfigured instance says so" "false" "$(json configured)"
check "the scheduler runs" "true" "$(json scheduler)"
check "health is not cached" "no-store" "$(header /api/health Cache-Control)"
check "pages go to setup" "307" "$(status /tasks)"
check "  at /setup" "/setup" "$(header /tasks Location | sed 's#^https\?://[^/]*##')"
check "the setup page" "200" "$(status /setup)"
check "the Chrome extension download" "200" "$(status /extension/stellar-focus-chrome.zip)"
check "the Firefox extension download" "200" "$(status /extension/stellar-focus-firefox.zip)"
check "it runs as node" "node" "$(docker exec "$name" whoami)"
check "the config lives in the /data volume" "map[/data:{}]" "$(docker inspect --format '{{.Config.Volumes}}' "$name")"
docker inspect --format '{{.Config.Healthcheck.Test}}' "$name" | grep -q /api/health \
  && echo "ok   the image has a HEALTHCHECK" || { echo "FAIL HEALTHCHECK"; fail=1; }
exit $fail
