#!/usr/bin/env node
// Turn results/runs.json (+ results/lab/fresh.jsonl) into results/summary.json and results/summary.md.
// Prices are list prices checked on 2026-12-07; see PRICES below and the README for sources.
import { readFileSync, writeFileSync, existsSync } from 'node:fs';

const PRICES = {
  hostedPerMinute: 0.006, // GitHub-hosted 2-core Linux x64, private repo (docs.github.com, actions-runner-pricing)
  includedPerMonth: { free: 12, team: 18 }, // GitHub included compute, USD per month
  droplets: {
    'ddbench-1c2g': { size: 's-1vcpu-2gb', hourly: 0.01786, monthly: 12 },
    'ddbench-2c4g': { size: 's-2vcpu-4gb', hourly: 0.03571, monthly: 24 },
    'ddbench-2c4g-intel': { size: 's-2vcpu-4gb-intel', hourly: 0.04167, monthly: 28 },
    'ddbench-4c8g': { size: 's-4vcpu-8gb', hourly: 0.07143, monthly: 48 },
    'ddbench-fresh': { size: 's-2vcpu-4gb', hourly: 0.03571, monthly: 24 },
  },
};
const MONTH_S = 30 * 24 * 3600;

const t = (s) => Date.parse(s) / 1000;
const dur = (step) => (step && step.started_at && step.completed_at ? t(step.completed_at) - t(step.started_at) : 0);
const median = (xs) => {
  const s = [...xs].sort((a, b) => a - b);
  const m = Math.floor(s.length / 2);
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
};
const stats = (xs) => ({ n: xs.length, median: median(xs), min: Math.min(...xs), max: Math.max(...xs) });

// Steps grouped into stages. Unknown step names fail loudly so nothing is silently dropped.
function stageOf(name) {
  if (name.startsWith('reset caches')) return 'reset';
  if (name === 'Set up job' || name.startsWith('Run actions/checkout') || name.startsWith('Run actions/setup-node')) return 'setup';
  if (name.startsWith('set up buildx') || name === 'machine info') return 'setup';
  if (name.startsWith('restore npm cache') || name === 'Run npm ci --no-audit --no-fund') return 'install';
  if (name === 'Run npm run lint' || name === 'Run npm run typecheck') return 'lint+types';
  if (name === 'Run npm test') return 'test';
  if (name.startsWith('stamp source') || name.startsWith('docker build') || name.startsWith('smoke test')) return 'image';
  if (name.startsWith('Post ') || name === 'Complete job') return 'teardown';
  throw new Error(`unknown step: ${name}`);
}

const all = JSON.parse(readFileSync('results/runs.json', 'utf8'));
const excluded = [];
const rows = [];
const burstJobs = [];
for (const j of all) {
  const why =
    j.tag.startsWith('prime') ? 'cache priming run' :
    j.tag.startsWith('test') ? 'workflow test run' :
    j.run_attempt !== 1 ? 're-run attempt' :
    j.conclusion !== 'success' ? `conclusion ${j.conclusion}` : null;
  if (why) { excluded.push({ run_id: j.run_id, title: j.title, why }); continue; }
  // Burst runs answer a different question (queueing); keep them out of the per-run medians.
  if (j.tag.startsWith('burst')) { burstJobs.push(j); continue; }
  const stages = {};
  for (const s of j.steps) {
    if (s.conclusion === 'skipped') continue;
    const st = stageOf(s.name);
    stages[st] = (stages[st] ?? 0) + dur(s);
  }
  const wall = t(j.job_completed_at) - t(j.job_started_at);
  const reset = stages.reset ?? 0;
  const job = wall - reset;
  const row = {
    run_id: j.run_id, target: j.target, mode: j.mode, runner: j.runner_name,
    queue_s: t(j.job_started_at) - t(j.job_created_at),
    wall_s: wall, reset_s: reset, job_s: job, stages,
  };
  if (j.target === 'hosted') {
    row.billed_min = Math.ceil(wall / 60);
    row.cost = row.billed_min * PRICES.hostedPerMinute;
  } else {
    row.busy_cost = (job * PRICES.droplets[j.target].hourly) / 3600; // what the job's seconds cost at the hourly rate
  }
  rows.push(row);
}

const groups = {};
for (const r of rows) (groups[`${r.target} ${r.mode}`] ??= []).push(r);
const summary = {};
for (const [k, rs] of Object.entries(groups)) {
  const stageNames = [...new Set(rs.flatMap((r) => Object.keys(r.stages)))].filter((s) => s !== 'reset');
  summary[k] = {
    job_s: stats(rs.map((r) => r.job_s)),
    queue_s: stats(rs.map((r) => r.queue_s)),
    stages_median_s: Object.fromEntries(stageNames.map((s) => [s, median(rs.map((r) => r.stages[s] ?? 0))])),
    ...(rs[0].target === 'hosted'
      ? {
          billed_min: stats(rs.map((r) => r.billed_min)),
          // Mean, not median: a job near 60 s bills 1 or 2 minutes, and the bill is the sum.
          cost_per_run: rs.reduce((a, r) => a + r.cost, 0) / rs.length,
        }
      : { busy_cost_per_run: median(rs.map((r) => r.busy_cost)) }),
  };
}

// Fresh droplet per job: lifetime from the create call to the delete call.
let fresh = [];
if (existsSync('results/lab/fresh.jsonl')) {
  const byRun = Object.fromEntries(all.map((j) => [j.run_id, j]));
  fresh = readFileSync('results/lab/fresh.jsonl', 'utf8').trim().split('\n').map((l) => JSON.parse(l)).map((f) => {
    const j = byRun[f.run];
    const life = t(f.t_deleted) - t(f.t_create);
    return {
      tag: f.tag, run_id: f.run, conclusion: j?.conclusion,
      create_to_active_s: t(f.t_active) - t(f.t_create),
      create_to_job_start_s: j ? t(j.job_started_at) - t(f.t_create) : null,
      job_wall_s: j ? t(j.job_completed_at) - t(j.job_started_at) : null,
      droplet_lifetime_s: life,
      // DigitalOcean: per-second billing with a minimum of 60 seconds or $0.01, whichever is higher.
      droplet_cost: Math.max(0.01, (Math.max(60, life) * PRICES.droplets['ddbench-fresh'].hourly) / 3600),
    };
  });
}

// Break-even: runs per month where paid hosted minutes cost as much as an always-on droplet.
// JIT controller turnaround: from one ephemeral runner exiting to the next one listening.
const jit = {};
for (const label of Object.keys(PRICES.droplets)) {
  const path = `results/lab/jit-${label}.log`;
  if (!existsSync(path)) continue;
  const gaps = [];
  let exitAt = null;
  for (const line of readFileSync(path, 'utf8').split('\n')) {
    const ex = /^(\S+Z) exit /.exec(line);
    if (ex) { exitAt = t(ex[1]); continue; }
    const li = /^(\d{4}-\d\d-\d\d) (\d\d:\d\d:\d\d)Z: Listening for Jobs/.exec(line);
    if (li && exitAt != null) { gaps.push(t(`${li[1]}T${li[2]}Z`) - exitAt); exitAt = null; }
  }
  if (gaps.length) jit[label] = stats(gaps);
}

// Compare against the cheaper hosted mode: a team would drop a cache that makes runs longer.
const hostedModes = ['hosted cold', 'hosted warm'].filter((k) => summary[k]);
const hostedKey = hostedModes.sort((a, b) => summary[a].cost_per_run - summary[b].cost_per_run)[0];
const hosted = hostedKey ? summary[hostedKey] : null;
const breakEven = { basis: hostedKey ?? null };
if (hosted) {
  for (const [label, d] of Object.entries(PRICES.droplets)) {
    if (label === 'ddbench-fresh') continue;
    const warm = summary[`${label} warm`];
    breakEven[label] = {
      monthly: d.monthly,
      runs_no_allowance: Math.ceil(d.monthly / hosted.cost_per_run - 1e-9),
      runs_free_plan: Math.ceil((d.monthly + PRICES.includedPerMonth.free) / hosted.cost_per_run - 1e-9),
      runs_team_plan: Math.ceil((d.monthly + PRICES.includedPerMonth.team) / hosted.cost_per_run - 1e-9),
      // Job time plus the measured JIT turnaround between jobs; no failures, patching or idle gaps.
      capacity_runs_per_month: warm && jit[label] ? Math.floor(MONTH_S / (warm.job_s.median + jit[label].median)) : null,
    };
  }
}

// Bursts: N jobs dispatched together. Queue = job created to job started.
const bursts = {};
for (const j of burstJobs) {
  const key = `${j.target} ${j.mode} ${j.tag.split('-').pop()}`;
  (bursts[key] ??= []).push({ created: t(j.job_created_at), queue_s: t(j.job_started_at) - t(j.job_created_at), completed: t(j.job_completed_at), conclusion: j.conclusion, billed_min: Math.ceil((t(j.job_completed_at) - t(j.job_started_at)) / 60) });
}
for (const b of Object.values(bursts)) {
  b.sort((x, y) => x.queue_s - y.queue_s);
  // One clock for the whole burst: first job created to last job completed.
  const first = Math.min(...b.map((x) => x.created));
  for (const x of b) x.done_s = x.completed - first;
}

const result = { prices: PRICES, summary, fresh, breakEven, jit, bursts, excluded, jobs: rows.length };
writeFileSync('results/summary.json', JSON.stringify(result, null, 2) + '\n');

const f1 = (x) => (x == null ? '-' : Number(x).toFixed(1).replace(/\.0$/, ''));
let md = '| target | mode | n | job s (median, min-max) | queue s (median) | install | lint+types | test | image | cost per run |\n|---|---|---|---|---|---|---|---|---|---|\n';
for (const [k, s] of Object.entries(summary).sort()) {
  const [target, mode] = k.split(' ');
  const st = s.stages_median_s;
  const cost = s.cost_per_run != null ? `$${s.cost_per_run.toFixed(4)} mean (${s.billed_min.min}-${s.billed_min.max} billed min)` : `$${s.busy_cost_per_run.toFixed(4)} busy time`;
  md += `| ${target} | ${mode} | ${s.job_s.n} | ${f1(s.job_s.median)} (${f1(s.job_s.min)}-${f1(s.job_s.max)}) | ${f1(s.queue_s.median)} | ${f1(st.install)} | ${f1(st['lint+types'])} | ${f1(st.test)} | ${f1(st.image)} | ${cost} |\n`;
}
if (fresh.length) {
  md += '\n| fresh droplet run | create to active s | create to job start s | job s | droplet lifetime s | droplet cost |\n|---|---|---|---|---|---|\n';
  for (const f of fresh) md += `| ${f.tag} | ${f1(f.create_to_active_s)} | ${f1(f.create_to_job_start_s)} | ${f1(f.job_wall_s)} | ${f1(f.droplet_lifetime_s)} | $${f.droplet_cost.toFixed(4)} |\n`;
}
if (hosted) {
  md += `\nBreak-even basis: ${breakEven.basis}, $${hosted.cost_per_run.toFixed(3)} per run\n`;
  md += '\n| droplet | $/month | break-even runs/month (no allowance) | (Free plan $12 included) | (Team $18 included) | capacity runs/month, warm job + JIT turnaround, one at a time |\n|---|---|---|---|---|---|\n';
  for (const [k, b] of Object.entries(breakEven)) if (k !== 'basis') md += `| ${k} | ${b.monthly} | ${b.runs_no_allowance} | ${b.runs_free_plan} | ${b.runs_team_plan} | ${b.capacity_runs_per_month ?? '-'} |\n`;
}
for (const [k, g] of Object.entries(jit)) md += `\nJIT turnaround ${k}: median ${f1(g.median)} s (${f1(g.min)}-${f1(g.max)}, n=${g.n})`;
for (const [k, b] of Object.entries(bursts)) md += `\nBurst ${k}: queue s ${b.map((x) => f1(x.queue_s)).join(', ')}; first created to last done ${f1(Math.max(...b.map((x) => x.done_s)))} s${b.some((x) => x.conclusion !== 'success') ? ' (has failures)' : ''}`;
md += `\n\nExcluded: ${excluded.length} (${[...new Set(excluded.map((e) => e.why))].join(', ') || 'none'})\n`;
writeFileSync('results/summary.md', md);
console.log(md);
