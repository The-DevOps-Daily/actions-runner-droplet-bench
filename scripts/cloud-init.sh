#!/bin/bash
# User data for a runner droplet. No secrets in here: the runner gets its single-use
# JIT config later, from the controller, over SSH.
set -euo pipefail
exec > /var/log/runner-bootstrap.log 2>&1

# Host firewall first: deny every inbound port except SSH. The DigitalOcean cloud firewall
# (attached by droplet ID) is the control that matters; see prove-closed.sh for why.
ufw default deny incoming
ufw default allow outgoing
ufw allow 22/tcp
ufw --force enable

export DEBIAN_FRONTEND=noninteractive
APT="apt-get -o DPkg::Lock::Timeout=600 -q"
$APT update
$APT install -y docker.io docker-buildx jq curl

useradd -m -s /bin/bash runner
usermod -aG docker runner # docker group = root on this host; see the post's security section
install -d -o runner -g runner -m 700 /home/runner/.ssh
install -o runner -g runner -m 600 /root/.ssh/authorized_keys /home/runner/.ssh/authorized_keys

V=2.338.2
SHA=baebf204307bac6193480852732f0aba2ae97b6c5597c244f4d5558390147c40
mkdir -p /home/runner/actions-runner
cd /home/runner/actions-runner
curl -fsSL -o runner.tgz "https://github.com/actions/runner/releases/download/v$V/actions-runner-linux-x64-$V.tar.gz"
echo "$SHA  runner.tgz" | sha256sum -c -
tar xzf runner.tgz
rm runner.tgz
./bin/installdependencies.sh
chown -R runner:runner /home/runner

# Optional: start an ephemeral runner straight away (used by fresh-vm.sh). The JIT config is
# single-use and bound to this one runner.
if [ -s /root/jitconfig ]; then
  install -o runner -g runner -m 600 /root/jitconfig /home/runner/jitconfig
  rm /root/jitconfig
  setsid nohup sudo -u runner bash -c 'cd ~/actions-runner && ./run.sh --jitconfig "$(cat ~/jitconfig)"' \
    >> /var/log/runner.log 2>&1 < /dev/null &
fi
touch /var/lib/runner-ready
