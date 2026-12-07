#!/usr/bin/env bash
# Delete every lab droplet and the firewall, then show that nothing is left.
set -uo pipefail
doctl compute droplet delete --tag-name ddbench --force
fw=$(doctl compute firewall list --format ID,Name --no-header | awk '$2=="ddbench-fw"{print $1}')
[ -n "$fw" ] && doctl compute firewall delete "$fw" --force
sleep 5
doctl compute droplet list --tag-name ddbench --format ID,Name --no-header | grep . && echo "STILL RUNNING" || echo "no ddbench droplets left"
