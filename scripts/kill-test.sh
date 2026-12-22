#!/usr/bin/env bash
# Kills the server with no warning, again and again, while messages are being sent and
# delivered. Then checks that every message it accepted reached the shop, in order.
#   docker compose up -d --wait db && scripts/kill-test.sh
set -euo pipefail
cd "$(dirname "$0")/.."
dir=$(mktemp -d); export PORT=8099
go build -o "$dir/taopo" ./cmd/taopo
url=http://localhost:$PORT pid=
start() { "$dir/taopo" 2>>"$dir/log" & pid=$!; until curl -sf -m 1 $url/api/health >/dev/null; do sleep .05; done; }
trap 'kill $pid 2>/dev/null || true; rm -rf "$dir"' EXIT
start
gate=$(curl -sf -X POST $url/api/gates -d '{}')
id=$(jq -r .id <<<"$gate") auth="Authorization: Bearer $(jq -r .token <<<"$gate")" key=$(jq -r '.sendUrl|split("/")|last' <<<"$gate")
curl -sf -X PUT -H "$auth" $url/api/gates/$id/shop -d '{"open":true}' >/dev/null

( for i in $(seq 1 120); do
    # Written down only if the server said 202, which is its promise.
    curl -sf -m 3 -X POST $url/in/$key -d "{\"n\":$i}" 2>/dev/null | jq -r .id >>"$dir/accepted" || true
    sleep .06
  done ) & sender=$!
kills=0
while kill -0 $sender 2>/dev/null; do sleep .7; kill -9 $pid; wait $pid 2>/dev/null || true; kills=$((kills+1)); start; done

for _ in $(seq 1 90); do
  [ "$(curl -s -H "$auth" $url/api/gates/$id | jq .counts.waiting)" = 0 ] && break; sleep .5
done
docker compose exec -T db psql -U taopo -tAc "SELECT r.message_id FROM shop.received r JOIN messages m ON m.id = r.message_id WHERE r.gate_id = '$id' ORDER BY m.seq" >"$dir/arrived"
docker compose exec -T db psql -U taopo -tAc "SELECT message_id FROM shop.received WHERE gate_id = '$id' ORDER BY at" >"$dir/by_time"
accepted=$(wc -l <"$dir/accepted" | tr -d ' ') missing=$(grep -vxFf "$dir/arrived" "$dir/accepted" | wc -l | tr -d ' ' || true)
repeats=$(docker compose exec -T db psql -U taopo -tAc "SELECT COALESCE(sum(copies - 1), 0) FROM shop.received WHERE gate_id = '$id'")
curl -s -X DELETE -H "$auth" $url/api/gates/$id
echo "killed $kills times, accepted $accepted, missing $missing, repeats ignored by the shop $repeats"
cmp -s "$dir/arrived" "$dir/by_time" && echo "order kept" || { echo "order broken"; exit 1; }
[ "$accepted" -gt 0 ] && [ "$missing" = 0 ]
