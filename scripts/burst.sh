#!/usr/bin/env bash
# Dispatch N jobs at once to one target and wait for all of them: shows queueing on a
# single self-hosted runner, which runs one job at a time.
# Usage: scripts/burst.sh <owner/repo> <target> <n> [mode]
set -euo pipefail
REPO=$1 TARGET=$2 N=$3 MODE=${4:-warm}
stamp=$(date +%s)
for i in $(seq 1 "$N"); do
  # The dispatch API sometimes returns HTTP 500; retry a few times.
  for _ in 1 2 3 4 5; do
    gh workflow run bench.yml --repo "$REPO" -f target="$TARGET" -f mode="$MODE" -f tag="burst$i-$stamp" >/dev/null && break
    sleep 3
  done
done
sleep 20
for _ in $(seq 1 240); do
  left=$(gh run list --repo "$REPO" --workflow bench.yml -L 50 --json displayTitle,status \
    --jq "[.[] | select((.displayTitle | contains(\"-$stamp\")) and .status != \"completed\")] | length")
  [ "$left" = 0 ] && break
  sleep 15
done
echo "$(date -u +%FT%TZ) burst $TARGET $MODE x$N stamp=$stamp done"
