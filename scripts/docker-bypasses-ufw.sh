#!/usr/bin/env bash
# Show that a port published with `docker run -p` skips ufw, and that the cloud firewall still holds.
# Usage: ADMIN_CIDR=... scripts/docker-bypasses-ufw.sh <target-ip>
set -uo pipefail
: "${ADMIN_CIDR:?}"
T=$1
fw=$(doctl compute firewall list --format ID,Name --no-header | awk '$2=="ddbench-fw"{print $1}')
probe() { if timeout 5 bash -c "</dev/tcp/$T/$1" 2>/dev/null; then echo "$T:$1 OPEN"; else echo "$T:$1 closed (no connection in 5 s)"; fi; }
ssh "root@$T" 'ufw status | head -6; docker run -d --rm --name pubtest -p 9998:8080 busybox httpd -f -p 8080 >/dev/null; sleep 2; ss -ltn | grep 9998'
echo "--- 1. cloud firewall allows only SSH: published port 9998"
probe 9998
echo "--- 2. cloud firewall opened for 9998 from the admin address only; ufw on the host still denies 9998"
doctl compute firewall add-rules "$fw" --inbound-rules "protocol:tcp,ports:9998,address:$ADMIN_CIDR"
sleep 20
probe 9998
doctl compute firewall remove-rules "$fw" --inbound-rules "protocol:tcp,ports:9998,address:$ADMIN_CIDR"
sleep 20
echo "--- 3. rule removed again"
probe 9998
ssh "root@$T" 'docker rm -f pubtest >/dev/null; iptables -S DOCKER 2>/dev/null | grep 8080 || echo "container gone"'
