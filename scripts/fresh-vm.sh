#!/usr/bin/env bash
# One brand-new droplet per job: dispatch the job, create a droplet whose user data starts a
# JIT runner, wait for the job, destroy the droplet. Measures what full isolation costs.
# Usage: ADMIN_CIDR=... SSH_KEY_ID=... scripts/fresh-vm.sh <owner/repo> <runs> [size]
set -euo pipefail
REPO=$1 RUNS=$2 SIZE=${3:-s-2vcpu-4gb}
REGION=${REGION:-nyc3}
: "${SSH_KEY_ID:?}"
cd "$(dirname "$0")/.."
mkdir -p results/lab
fw=$(doctl compute firewall list --format ID,Name --no-header | awk '$2=="ddbench-fw"{print $1}')
[ -n "$fw" ] || { echo "run lab-up.sh first (it creates the firewall)"; exit 1; }
id=""
# Never leave a droplet behind: delete the current one on any exit, error or Ctrl-C.
cleanup() { [ -n "$id" ] && doctl compute droplet delete "$id" --force >/dev/null 2>&1 && echo "cleanup: deleted droplet $id"; }
trap cleanup EXIT
for i in $(seq 1 "$RUNS"); do
  tag="fresh$i-$(date +%s)"
  title="bench ddbench-fresh cold $tag"
  gh workflow run bench.yml --repo "$REPO" -f target=ddbench-fresh -f mode=cold -f tag="$tag"
  ud=$(mktemp)
  {
    echo '#!/bin/bash'
    echo 'umask 077'
    printf "printf '%%s' '%s' > /root/jitconfig\n" "$(gh api -X POST "repos/$REPO/actions/runners/generate-jitconfig" \
      -f name="ddbench-fresh-$tag" -F runner_group_id=1 -f 'labels[]=ddbench-fresh' -f work_folder=_work --jq .encoded_jit_config)"
    tail -n +2 scripts/cloud-init.sh
  } > "$ud"
  t_create=$(date -u +%FT%T.%3NZ)
  id=$(doctl compute droplet create "ddbench-fresh-$i" --size "$SIZE" --image ubuntu-24-04-x64 --region "$REGION" \
    --ssh-keys "$SSH_KEY_ID" --tag-name ddbench --user-data-file "$ud" --format ID --no-header)
  rm -f "$ud"
  doctl compute firewall add-droplets "$fw" --droplet-ids "$id"
  for _ in $(seq 1 100); do [ "$(doctl compute droplet get "$id" --format Status --no-header)" = active ] && break; sleep 3; done
  t_active=$(date -u +%FT%T.%3NZ)
  run=""
  for _ in $(seq 1 100); do
    [ -n "$run" ] && break
    run=$(gh run list --repo "$REPO" --workflow bench.yml -L 50 --json databaseId,displayTitle \
      --jq ".[] | select(.displayTitle == \"$title\") | .databaseId" | head -1)
    sleep 3
  done
  # Wait longer than the job's 30-minute timeout, so a running job is never cut off.
  for _ in $(seq 1 210); do
    [ "$(gh run view "$run" --repo "$REPO" --json status --jq .status)" = completed ] && break
    sleep 10
  done
  doctl compute droplet delete "$id" --force
  t_deleted=$(date -u +%FT%T.%3NZ)
  did=$id
  id=""
  echo "{\"tag\":\"$tag\",\"run\":$run,\"size\":\"$SIZE\",\"droplet\":$did,\"t_create\":\"$t_create\",\"t_active\":\"$t_active\",\"t_deleted\":\"$t_deleted\"}" \
    | tee -a results/lab/fresh.jsonl
done
