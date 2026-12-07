#!/usr/bin/env bash
# One brand-new droplet per job: dispatch the job, create a droplet whose user data starts a
# JIT runner, wait for the job, destroy the droplet. No job runs on a machine an earlier job used.
# Usage: ADMIN_CIDR=... SSH_KEY_ID=... scripts/fresh-vm.sh <owner/repo> <runs> [size]
set -euo pipefail
REPO=$1 RUNS=$2 SIZE=${3:-s-2vcpu-4gb}
REGION=${REGION:-nyc3}
START_DEADLINE_S=${START_DEADLINE_S:-900} # boot + bootstrap + pickup
JOB_DEADLINE_S=${JOB_DEADLINE_S:-2100}    # longer than the job's 30-minute timeout
: "${SSH_KEY_ID:?}"
cd "$(dirname "$0")/.."
mkdir -p results/lab
fw=$(doctl compute firewall list --format ID,Name --no-header | awk '$2=="ddbench-fw"{print $1}')
[ -n "$fw" ] || { echo "run lab-up.sh first (it creates the firewall)"; exit 1; }

id=""
# Delete the droplet and check that it is gone. Safe to call twice.
delete_droplet() {
  [ -n "$id" ] || return 0
  doctl compute droplet delete "$id" --force >/dev/null 2>&1 || true
  for _ in $(seq 1 40); do
    if ! doctl compute droplet get "$id" >/dev/null 2>&1; then id=""; return 0; fi
    sleep 3
  done
  echo "WARNING: droplet $id still exists, delete it by hand" >&2
  return 1
}
# On any exit (error, timeout, Ctrl-C), keep the exit code and never leave a droplet behind.
on_exit() { rc=$?; delete_droplet || rc=1; exit "$rc"; }
trap on_exit EXIT
trap 'exit 130' INT TERM
fail() { echo "$1" >&2; exit 1; }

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

  deadline=$(( $(date +%s) + START_DEADLINE_S ))
  until [ "$(doctl compute droplet get "$id" --format Status --no-header)" = active ]; do
    [ "$(date +%s)" -lt "$deadline" ] || fail "timeout: droplet $id not active"
    sleep 3
  done
  t_active=$(date -u +%FT%T.%3NZ)

  run=""
  until [ -n "$run" ]; do
    [ "$(date +%s)" -lt "$deadline" ] || fail "timeout: run for $tag not found"
    sleep 3
    run=$(gh run list --repo "$REPO" --workflow bench.yml -L 50 --json databaseId,displayTitle \
      --jq ".[] | select(.displayTitle == \"$title\") | .databaseId" | head -1)
  done
  # Queue deadline: the job must start before the droplet has had START_DEADLINE_S to boot.
  until [ "$(gh run view "$run" --repo "$REPO" --json status --jq .status)" != queued ]; do
    [ "$(date +%s)" -lt "$deadline" ] || fail "timeout: job for $tag never started"
    sleep 5
  done
  # Execution deadline counts from the job start, so a running job is not cut off.
  deadline=$(( $(date +%s) + JOB_DEADLINE_S ))
  until [ "$(gh run view "$run" --repo "$REPO" --json status --jq .status)" = completed ]; do
    [ "$(date +%s)" -lt "$deadline" ] || fail "timeout: job for $tag still running"
    sleep 10
  done
  did=$id
  delete_droplet || fail "could not delete droplet $did"
  t_deleted=$(date -u +%FT%T.%3NZ)
  echo "{\"tag\":\"$tag\",\"run\":$run,\"size\":\"$SIZE\",\"droplet\":$did,\"t_create\":\"$t_create\",\"t_active\":\"$t_active\",\"t_deleted\":\"$t_deleted\"}" \
    | tee -a results/lab/fresh.jsonl
done
