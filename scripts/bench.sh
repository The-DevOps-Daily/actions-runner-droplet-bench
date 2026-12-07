#!/usr/bin/env bash
# Dispatch N cold/warm pairs to one target, one run at a time, and wait for each.
# Usage: scripts/bench.sh <owner/repo> <target> <pairs> [prime]
set -euo pipefail
REPO=$1 TARGET=$2 PAIRS=$3 PRIME=${4:-}
run_one() {
  local mode=$1 tag=$2 title id status
  title="bench $TARGET $mode $tag"
  gh workflow run bench.yml --repo "$REPO" -f target="$TARGET" -f mode="$mode" -f tag="$tag"
  for _ in $(seq 1 60); do
    id=$(gh run list --repo "$REPO" --workflow bench.yml -L 50 --json databaseId,displayTitle \
      --jq ".[] | select(.displayTitle == \"$title\") | .databaseId" | head -1)
    [ -n "$id" ] && break
    sleep 5
  done
  for _ in $(seq 1 120); do
    status=$(gh run view "$id" --repo "$REPO" --json status,conclusion --jq '.status + " " + .conclusion')
    case $status in completed*) break ;; esac
    sleep 15
  done
  echo "$(date -u +%FT%TZ) $title run=$id $status"
}
# Hosted warm runs need something in the Actions cache first; the prime run is excluded later.
[ "$PRIME" = prime ] && run_one warm "prime-$(date +%s)"
for i in $(seq 1 "$PAIRS"); do
  run_one cold "r$i-$(date +%s)"
  run_one warm "r$i-$(date +%s)"
done
