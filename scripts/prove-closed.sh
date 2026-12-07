#!/usr/bin/env bash
# Prove from outside that only SSH from the admin address gets in.
# Usage: scripts/prove-closed.sh <target-ip> <other-droplet-ip>
#   - from here (the admin address): port 22 must connect, a test listener on 9999 must time out
#   - from another droplet (not in the allow list): port 22 must time out
set -uo pipefail
T=$1 OTHER=$2
ssh "root@$T" 'nohup python3 -m http.server 9999 >/dev/null 2>&1 & sleep 1; ss -ltn | grep -E ":(22|9999) "'
echo "--- from admin address"
nc -zv -w 5 "$T" 22 2>&1
nc -zv -w 5 "$T" 9999 2>&1 || echo "9999: closed (timed out) as expected"
echo "--- from another droplet"
ssh "root@$OTHER" "nc -zv -w 5 $T 22 2>&1 || echo '22: closed (timed out) as expected'"
ssh "root@$T" 'pkill -f "http.server 9999"'
