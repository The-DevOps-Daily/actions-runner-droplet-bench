#!/usr/bin/env bash
# Prove from outside that only SSH from the admin address gets in.
# Usage: scripts/prove-closed.sh <target-ip> <other-droplet-ip>
#   - from here (the admin address): port 22 must connect, a test listener on 9999 must time out
#   - from another droplet (not in the allow list): port 22 must time out
set -uo pipefail
T=$1 OTHER=$2
probe='p() { if timeout 5 bash -c "</dev/tcp/$1/$2" 2>/dev/null; then echo "$1:$2 OPEN"; else echo "$1:$2 closed (no connection in 5 s)"; fi; }'
ssh "root@$T" 'nohup python3 -m http.server 9999 >/dev/null 2>&1 & sleep 1; ss -ltn | grep -E ":(22|9999) " | sort -u'
echo "--- from the admin address"
bash -c "$probe; p $T 22; p $T 9999"
echo "--- from another droplet (not in the allow list)"
ssh "root@$OTHER" "$probe; p $T 22; p $T 9999"
ssh "root@$T" 'pkill -f "http.server 9999"'
