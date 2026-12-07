#!/usr/bin/env bash
# Controller loop: runs on a machine you trust, NOT on the runner. For every job it mints a
# single-use just-in-time (JIT) runner config with the GitHub API, starts an ephemeral runner
# with it over SSH, and wipes the job workspace afterwards. The GitHub token never touches the droplet.
# Usage: scripts/jit-loop.sh <owner/repo> <droplet-ip> <label>
set -uo pipefail
REPO=$1 HOST=$2 LABEL=$3
cd "$(dirname "$0")/.."
mkdir -p results/lab
LOG=results/lab/jit-$LABEL.log
while true; do
  name="$LABEL-$(date +%s)"
  jit=$(gh api -X POST "repos/$REPO/actions/runners/generate-jitconfig" \
    -f name="$name" -F runner_group_id=1 -f "labels[]=$LABEL" -f work_folder=_work \
    --jq .encoded_jit_config) || { sleep 10; continue; }
  echo "$(date -u +%FT%T.%3NZ) start $name" >> "$LOG"
  # Pass the config on stdin, so it never shows up in this machine's process list.
  printf '%s\n' "$jit" | ssh -o ServerAliveInterval=30 "runner@$HOST" \
    'read -r J; cd ~/actions-runner && exec ./run.sh --jitconfig "$J"' >> "$LOG" 2>&1
  echo "$(date -u +%FT%T.%3NZ) exit $name rc=$?" >> "$LOG"
  # Ephemeral runner, persistent disk: the workspace goes, the caches (~/.npm, Docker layers,
  # the Node tool cache) stay. That is what makes "warm" fast, and what a malicious job could poison.
  ssh "runner@$HOST" 'rm -rf ~/actions-runner/_work/actions-runner-droplet-bench ~/actions-runner/_work/_temp' >> "$LOG" 2>&1
done
