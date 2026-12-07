#!/usr/bin/env bash
# Create the runner droplets, attach the cloud firewall BY DROPLET ID, and wait for bootstrap.
# Usage: ADMIN_CIDR=203.0.113.7/32 SSH_KEY_ID=123 scripts/lab-up.sh ddbench-1c2g:s-1vcpu-2gb ddbench-2c4g:s-2vcpu-4gb ...
set -euo pipefail
: "${ADMIN_CIDR:?your public IP/32, the only source allowed to SSH}"
: "${SSH_KEY_ID:?DigitalOcean SSH key ID}"
REGION=${REGION:-nyc3}
IMAGE=${IMAGE:-ubuntu-24-04-x64}
TAG=ddbench
cd "$(dirname "$0")/.."
mkdir -p results/lab

fw=$(doctl compute firewall list --format ID,Name --no-header | awk '$2=="ddbench-fw"{print $1}')
if [ -z "$fw" ]; then
  fw=$(doctl compute firewall create --name ddbench-fw \
    --inbound-rules "protocol:tcp,ports:22,address:$ADMIN_CIDR" \
    --outbound-rules "protocol:tcp,ports:all,address:0.0.0.0/0,address:::/0 protocol:udp,ports:all,address:0.0.0.0/0,address:::/0 protocol:icmp,address:0.0.0.0/0,address:::/0" \
    --format ID --no-header)
fi
echo "firewall $fw"

for spec in "$@"; do
  name=${spec%%:*} size=${spec##*:}
  id=$(doctl compute droplet create "$name" --size "$size" --image "$IMAGE" --region "$REGION" \
    --ssh-keys "$SSH_KEY_ID" --tag-name "$TAG" --user-data-file scripts/cloud-init.sh \
    --format ID --no-header)
  # Tag-based firewall rules did not always cover brand-new droplets for us; attach by ID.
  doctl compute firewall add-droplets "$fw" --droplet-ids "$id"
  echo "$name $size $id $(date -u +%FT%TZ)" | tee -a results/lab/droplets.txt
done

for spec in "$@"; do
  name=${spec%%:*}
  until ip=$(doctl compute droplet get "$name" --format PublicIPv4 --no-header) && [ -n "$ip" ]; do sleep 5; done
  echo "$name $ip" >> results/lab/ips.txt
  until ssh -o StrictHostKeyChecking=accept-new -o ConnectTimeout=5 "root@$ip" test -f /var/lib/runner-ready 2>/dev/null; do sleep 10; done
  echo "$name ready"
done
