# actions-runner-droplet-bench

The same CI job (npm ci, ESLint, `tsc`, a Vitest suite, a Docker image build and a smoke test of the image) run on GitHub-hosted `ubuntu-latest` and on self-hosted runners on four DigitalOcean droplet plans, cold and warm, with the cost of each. The write-up is on DevOps Daily: [Self-hosted GitHub Actions runners on a droplet: when they beat paid minutes, measured](https://devops-daily.com/posts/self-hosted-github-actions-runner-droplet-vs-paid-minutes).

Run it in your own private repository (in a public one, hosted runners have 4 vCPUs and are free), and start with an empty `results/` directory so the analysis only sees your runs:

```bash
rm -rf results && mkdir -p results/lab
# 1. droplets + cloud firewall attached by droplet ID (needs doctl and gh, logged in)
ADMIN_CIDR=203.0.113.7/32 SSH_KEY_ID=<id> scripts/lab-up.sh \
  ddbench-1c2g:s-1vcpu-2gb ddbench-2c4g:s-2vcpu-4gb ddbench-2c4g-intel:s-2vcpu-4gb-intel ddbench-4c8g:s-4vcpu-8gb

# 2. prove from outside that only SSH from your address gets in
scripts/prove-closed.sh <droplet-ip> <other-droplet-ip>

# 3. one controller loop per droplet: a single-use JIT runner per job
scripts/jit-loop.sh <owner/repo> <droplet-ip> ddbench-2c4g & LOOP=$!

# 4. 10 cold/warm pairs per target, one run at a time
scripts/bench.sh <owner/repo> hosted 10 prime
scripts/bench.sh <owner/repo> ddbench-2c4g 10

# 5. a brand-new droplet per job (no reused VM state), 3 runs
ADMIN_CIDR=... SSH_KEY_ID=... scripts/fresh-vm.sh <owner/repo> 3

# 6. extras: 5 jobs at once, and a plain CPU check on an idle host
scripts/burst.sh <owner/repo> ddbench-2c4g 5 warm
ssh root@<droplet-ip> 'bash -s' < scripts/cpu-check.sh

# 7. results
node scripts/collect.mjs <owner/repo>   # -> results/runs.json
node scripts/analyze.mjs                # -> results/summary.json, results/summary.md

# 8. stop the controller loops, then tear down
kill $LOOP
scripts/lab-down.sh
```

## What is in here

| Path | What it does |
| --- | --- |
| `src/`, `test/` | The workload: a small Fastify orders API with Zod validation and a Vitest suite. The property tests run a fixed 120,000 cases each, so every run does the same CPU work. |
| `Dockerfile` | Three-stage image build on `node:24-slim`. |
| `.github/workflows/bench.yml` | The job. `workflow_dispatch` only, so a fork cannot start it. A self-hosted `cold` run deletes `~/.npm`, the Node.js tool cache and all Docker state first; a hosted `cold` run uses no cache steps. `warm` uses each platform's usual cache (Actions cache and Buildx on hosted, the runner's own disk on a droplet). |
| `scripts/cloud-init.sh` | Droplet bootstrap: ufw, Docker, a `runner` user, the runner tarball checked against its SHA-256. No secrets. |
| `scripts/lab-up.sh` | Creates the droplets and attaches the cloud firewall by droplet ID. |
| `scripts/prove-closed.sh` | Probes the droplet from the admin address and from another droplet. |
| `scripts/docker-bypasses-ufw.sh` | Shows that a `docker run -p` port is not blocked by ufw, and that the cloud firewall still blocks it. |
| `scripts/jit-loop.sh` | Controller loop. Mints a just-in-time runner config per job with the GitHub API and starts the runner over SSH. The GitHub token stays on the controller. |
| `scripts/fresh-vm.sh` | One new droplet per job: create, run one job, destroy. On any exit it deletes the droplet and checks that it is gone; it fails loudly on timeouts. |
| `scripts/burst.sh` | Dispatches N jobs at once to one target, to see queueing on a single runner. |
| `scripts/cpu-check.sh`, `.github/workflows/cpu.yml` | A fixed pure-Python loop, best of 3, on a droplet or on `ubuntu-latest`. |
| `scripts/collect.mjs`, `scripts/analyze.mjs` | Pull job and step timings from the API, then summarise. |
| `results/` | The recorded runs and the summary the post quotes. |

## Results (7 December 2026, droplets in nyc3)

Seconds, medians of 10 runs (9 for Premium Intel warm, where one build failed; see `results/lab/buildkit-failure.txt`). Droplet cold runs exclude the step that deletes the caches. "busy time" is the job's seconds at the droplet's hourly rate, not what you pay for an always-on droplet. Fresh droplets are priced with DigitalOcean's minimum charge of 60 seconds or $0.01, whichever is higher.

| target | mode | n | job s (median, min-max) | queue s (median) | install | lint+types | test | image | cost per run |
|---|---|---|---|---|---|---|---|---|---|
| ddbench-1c2g | cold | 10 | 140 (123-182) | 1 | 10 | 40 | 23 | 40.5 | $0.0007 busy time |
| ddbench-1c2g | warm | 10 | 96 (86-148) | 2 | 6 | 41.5 | 23 | 13 | $0.0005 busy time |
| ddbench-2c4g | cold | 10 | 99 (96-103) | 1.5 | 7 | 25 | 23.5 | 28 | $0.0010 busy time |
| ddbench-2c4g | warm | 10 | 73.5 (70-147) | 1.5 | 5 | 25 | 23.5 | 9.5 | $0.0007 busy time |
| ddbench-2c4g-intel | cold | 10 | 151.5 (130-178) | 2 | 13.5 | 40.5 | 27 | 43 | $0.0018 busy time |
| ddbench-2c4g-intel | warm | 9 | 103 (92-120) | 1 | 8 | 37 | 31 | 15 | $0.0012 busy time |
| ddbench-4c8g | cold | 10 | 71.5 (69-78) | 1.5 | 6 | 18 | 10 | 21.5 | $0.0014 busy time |
| ddbench-4c8g | warm | 10 | 49.5 (47-56) | 1.5 | 4 | 18.5 | 11 | 7 | $0.0010 busy time |
| ddbench-fresh | cold | 3 | 96 (94-98) | 193 | 8 | 25 | 21 | 28 | $0.0010 busy time |
| hosted | cold | 10 | 51.5 (39-58) | 3 | 3.5 | 12 | 8 | 18.5 | $0.0060 mean (1-1 billed min) |
| hosted | warm | 10 | 72.5 (65-82) | 2 | 4.5 | 13.5 | 8.5 | 25 | $0.0120 mean (2-2 billed min) |

| fresh droplet run | create to active s | create to job start s | job s | droplet lifetime s | droplet cost |
|---|---|---|---|---|---|
| fresh1-1796661806 | 26.7 | 192.9 | 96 | 301.1 | $0.0100 |
| fresh2-1796662111 | 25.2 | 188.9 | 98 | 298.9 | $0.0100 |
| fresh3-1796662413 | 25.7 | 207.9 | 95 | 311.5 | $0.0100 |

Break-even basis: hosted cold, $0.006 per run

| droplet | $/month | break-even runs/month (no allowance) | (Free plan $12 included) | (Team $18 included) | capacity runs/month, warm job + JIT turnaround, one at a time |
|---|---|---|---|---|---|
| ddbench-1c2g | 12 | 2000 | 4000 | 5000 | 25041 |
| ddbench-2c4g | 24 | 4000 | 6000 | 7000 | 31695 |
| ddbench-2c4g-intel | 28 | 4667 | 6667 | 7667 | 23111 |
| ddbench-4c8g | 48 | 8000 | 10000 | 11000 | 45167 |

JIT turnaround ddbench-1c2g: median 7.5 s (6.9-10.6, n=21)
JIT turnaround ddbench-2c4g: median 8.3 s (7.4-10.7, n=27)
JIT turnaround ddbench-2c4g-intel: median 9.2 s (8.2-10.9, n=20)
JIT turnaround ddbench-4c8g: median 7.9 s (7.2-8.9, n=21)
Burst hosted cold 1796663459: queue s 2, 2, 3, 3, 3; first created to last done 79 s
Burst ddbench-2c4g warm 1796664023: queue s 1, 79, 160, 239, 323; first created to last done 406 s

Excluded: 9 (workflow test run, cache priming run, conclusion failure)

Counted: 99 successful runs of the main protocol (10 cold/warm pairs per target, one Premium Intel failure left out) and 3 fresh-droplet runs. Not counted in the medians: 10 burst jobs, 7 workflow test runs and 1 cache-priming run, all in `results/runs.json`.

Raw data: `results/runs.json` (every job and step from the API), `results/lab/` (controller logs, firewall probes, CPU checks, the CPU model of every hosted job, repository settings, droplet lifetimes; IP addresses replaced with droplet names). The counted runs come from five commits that differ only in the list of `target` options in `bench.yml`; the job steps and the workload are the same in all of them.

Lab cost: 4.7 droplet-hours, $0.21 at list prices including the per-droplet minimum. GitHub-hosted: 48 billed minutes (42 from the 29 hosted bench, burst, test and priming jobs, 6 from CPU checks), inside the free organization's included compute.

## Prices used

Checked on 2026-12-07:

- GitHub-hosted Linux 2-core x64 (`ubuntu-latest` in a private repository): $0.006 a minute, each job rounded up to a whole minute ([docs](https://docs.github.com/en/billing/reference/actions-runner-pricing)). Self-hosted runners are free and do not use the included compute ([docs](https://docs.github.com/en/billing/concepts/product-billing/github-actions)).
- DigitalOcean Basic droplets: s-1vcpu-2gb $12/month, s-2vcpu-4gb $24/month, s-4vcpu-8gb $48/month (regular CPU), s-2vcpu-4gb-intel $28/month (Premium Intel), billed per second since 1 January 2026 with a minimum of 60 seconds or $0.01 per droplet, whichever is higher ([pricing](https://www.digitalocean.com/pricing/droplets)).

## Security

Do not point a public repository at these runners. Any workflow that runs a fork's pull request code would run it on the droplet, with Docker access, which is root on that host. Both workflows in this repository run only on `workflow_dispatch`, and its runners and droplets were deleted after the measurements (`results/lab/teardown.txt`). See the post for the setup we used and what it does not protect against.

## License

MIT
