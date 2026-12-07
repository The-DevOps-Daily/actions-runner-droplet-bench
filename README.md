# actions-runner-droplet-bench

The same CI job (npm ci, ESLint, `tsc`, a Vitest suite, a Docker image build and a smoke test of the image) run on GitHub-hosted `ubuntu-latest` and on self-hosted runners on three DigitalOcean droplet sizes, cold and warm, with the cost of each. The write-up is on DevOps Daily: [Self-hosted GitHub Actions runners on a droplet: when they beat paid minutes, measured](https://devops-daily.com/posts/self-hosted-github-actions-runner-droplet-vs-paid-minutes).

```bash
# 1. droplets + cloud firewall attached by droplet ID (needs doctl and gh, logged in)
ADMIN_CIDR=203.0.113.7/32 SSH_KEY_ID=<id> scripts/lab-up.sh \
  ddbench-1c2g:s-1vcpu-2gb ddbench-2c4g:s-2vcpu-4gb ddbench-4c8g:s-4vcpu-8gb

# 2. prove from outside that only SSH from your address gets in
scripts/prove-closed.sh <droplet-ip> <other-droplet-ip>

# 3. one controller loop per droplet: a single-use JIT runner per job
scripts/jit-loop.sh <owner/repo> <droplet-ip> ddbench-2c4g &

# 4. 10 cold/warm pairs per target, one run at a time
scripts/bench.sh <owner/repo> hosted 10 prime
scripts/bench.sh <owner/repo> ddbench-2c4g 10

# 5. a brand-new droplet per job (full isolation), 3 runs
ADMIN_CIDR=... SSH_KEY_ID=... scripts/fresh-vm.sh <owner/repo> 3

# 6. results
node scripts/collect.mjs <owner/repo>   # -> results/runs.json
node scripts/analyze.mjs                # -> results/summary.json, results/summary.md

# 7. tear down
scripts/lab-down.sh
```

## What is in here

| Path | What it does |
| --- | --- |
| `src/`, `test/` | The workload: a small Fastify orders API with Zod validation and a Vitest suite. The property tests run a fixed 120,000 cases each, so every run does the same CPU work. |
| `Dockerfile` | Three-stage image build on `node:24-slim`. |
| `.github/workflows/bench.yml` | The job. `workflow_dispatch` only, so a fork cannot start it. `cold` deletes every cache first; `warm` uses each platform's usual cache (Actions cache on hosted, the runner's own disk on a droplet). |
| `scripts/cloud-init.sh` | Droplet bootstrap: ufw, Docker, a `runner` user, the runner tarball checked against its SHA-256. No secrets. |
| `scripts/lab-up.sh` | Creates the droplets and attaches the cloud firewall by droplet ID. |
| `scripts/prove-closed.sh` | Probes the droplet from the admin address and from another droplet. |
| `scripts/docker-bypasses-ufw.sh` | Shows that a `docker run -p` port is not blocked by ufw, and that the cloud firewall still blocks it. |
| `scripts/jit-loop.sh` | Controller loop. Mints a just-in-time runner config per job with the GitHub API and starts the runner over SSH. The GitHub token stays on the controller. |
| `scripts/fresh-vm.sh` | One new droplet per job: create, run one job, destroy. |
| `scripts/collect.mjs`, `scripts/analyze.mjs` | Pull job and step timings from the API, then summarise. |
| `results/` | The recorded runs and the summary the post quotes. |

## Prices used

Checked on 2026-12-07:

- GitHub-hosted Linux 2-core x64 (`ubuntu-latest` in a private repository): $0.006 a minute, each job rounded up to a whole minute ([docs](https://docs.github.com/en/billing/reference/actions-runner-pricing)). Self-hosted runners are free and do not use the included compute ([docs](https://docs.github.com/en/billing/concepts/product-billing/github-actions)).
- DigitalOcean Basic droplets, regular CPU: s-1vcpu-2gb $12/month, s-2vcpu-4gb $24/month, s-4vcpu-8gb $48/month, billed per second since 1 January 2026 with a 60-second minimum ([pricing](https://www.digitalocean.com/pricing/droplets)).

## Security

Do not point a public repository at these runners. Any pull request from a fork could run code on the droplet, with Docker access, which is root on that host. This repository's workflow only runs on `workflow_dispatch`, and its runners were deleted after the measurements. See the post for the setup we used and what it does not protect against.

## License

MIT
